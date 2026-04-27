# MiFibra demo — IaC (Pulumi + GCP)

Infraestructura como código para desplegar la demo de **MiFibra** (Next.js 14 en modo `standalone`) en **Google Cloud Run**, construyendo la imagen directamente en **Cloud Build** (no requiere Docker local).

---

## Arquitectura

```
Dev ──▶ pulumi up ──▶ gcloud builds submit ──▶ Cloud Build
                                                   │
                                                   │ docker build (usa GITHUB_TOKEN de Secret Manager)
                                                   ▼
                                         Artifact Registry (compartido, europe-west1)
                                                   │
                                                   ▼
                                         Cloud Run v2  (público, scale-to-zero)
                                            envs: RESEND_API_KEY de Secret Manager
                                                   │
                                                   ▼
                                              Internet
```

Recursos gestionados por este stack:

| Tipo | Nombre | Propósito |
|------|--------|-----------|
| `gcp.projects.Service` × 4 | `artifactregistry`, `cloudbuild`, `run`, `secretmanager` | Habilita las APIs (idempotente) |
| `gcp.secretmanager.Secret` | `GITHUB_TOKEN` | Token para `@neuronal-ai-org/*` desde GitHub Packages (build-time) |
| `gcp.secretmanager.Secret` | `RESEND_API_KEY` | API key de Resend para `/api/send-email` (runtime) |
| `gcp.serviceaccount.Account` | `mifibra-demo-builder` | SA que ejecuta las builds |
| `gcp.projects.IAMMember` × 3 | `cb-builder`, `cb-artifact-writer`, `cb-logs-writer` | Permisos de la SA de Cloud Build |
| `gcp.secretmanager.SecretIamMember` | `cb-secret-access` | Lectura de `GITHUB_TOKEN` por la SA de build |
| `gcp.storage.Bucket` | `<project>-mifibra-demo-cloudbuild-staging` | Bucket regional de fuente de Cloud Build |
| `gcp.serviceaccount.Account` | `mifibra-demo-sa` | SA del Cloud Run |
| `gcp.secretmanager.SecretIamMember` | `runtime-secret-resend_api_key-access` | Lectura de `RESEND_API_KEY` por la SA del Cloud Run |
| `gcp.cloudrunv2.Service` | `mifibra-demo` | El servicio (público, scale-to-zero) |
| `gcp.cloudrunv2.ServiceIamMember` | `demo-no-auth` | `allUsers:roles/run.invoker` |

El Artifact Registry `demos-repository` es **compartido** entre todas las demos del proyecto y se crea una sola vez fuera de Pulumi (ver [Bootstrap](#bootstrap-una-sola-vez-por-proyecto)).

---

## Pre-requisitos

| Herramienta | Versión mínima |
|-------------|----------------|
| [gcloud CLI](https://cloud.google.com/sdk/docs/install) | 470+ |
| [Pulumi CLI](https://www.pulumi.com/docs/install/) | 3.100+ |
| [Node.js](https://nodejs.org/) | 20+ |
| npm | 10+ |

> No hace falta Docker — el build corre íntegramente en Cloud Build.

En GCP:

- Proyecto `prj-esp-demo-neuronus` con billing activo.
- Tu usuario con rol `roles/owner` (o el conjunto equivalente: `run.admin`, `artifactregistry.admin`, `cloudbuild.builds.editor`, `iam.serviceAccountAdmin`, `secretmanager.admin`, `serviceusage.serviceUsageAdmin`, `resourcemanager.projectIamAdmin`).

En Pulumi Cloud:

- Pertenecer a la org **`neuronal-ai`** con permisos de escritura sobre stacks.

---

## Bootstrap (una sola vez por proyecto)

Estos pasos crean el Artifact Registry compartido entre demos. Solo el primer owner que despliegue una demo en `prj-esp-demo-neuronus` lo necesita; el resto puede saltarlos.

```bash
gcloud config set project prj-esp-demo-neuronus

gcloud services enable artifactregistry.googleapis.com

gcloud artifacts repositories create demos-repository \
  --repository-format=docker \
  --location=europe-west1 \
  --description="Container images for neuronal.ai demos"
```

---

## Setup inicial (una vez por owner)

### 1. Autenticación

```bash
pulumi login
gcloud auth login
gcloud auth application-default login
gcloud config set project prj-esp-demo-neuronus
```

### 2. Instalar dependencias de Pulumi

```bash
cd iac
npm install
```

### 3. Crear/seleccionar stack

```bash
# Primera vez
pulumi stack init neuronal-ai/mifibra-demo/prj-esp-demo-neuronus

# Siguientes veces
pulumi stack select neuronal-ai/mifibra-demo/prj-esp-demo-neuronus
```

### 4. Primer `pulumi up` (va a fallar, es esperado)

```bash
pulumi up
```

Crea APIs, SAs, bindings IAM, los dos secretos `GITHUB_TOKEN` y `RESEND_API_KEY`, el bucket de staging. Luego **falla** en el paso `cloud-build` porque `GITHUB_TOKEN` aún no tiene valor (y `RESEND_API_KEY` tampoco lo tendría al deployar el servicio). Es normal — vamos al paso 5.

### 5. Rellenar secretos

#### `GITHUB_TOKEN` (necesario para el build)

Token con scope `read:packages` para la org `@neuronal-ai-org`. Puedes reutilizar el mismo PAT que ya usas en el proyecto Adeslas.

**Bash / Linux / macOS:**
```bash
gh auth refresh -h github.com -s read:packages
gh auth token | tr -d '\n' | \
  gcloud secrets versions add GITHUB_TOKEN \
    --data-file=- \
    --project=prj-esp-demo-neuronus
```

**PowerShell (Windows):**
```powershell
$tokenFile = Join-Path $env:TEMP "gh_token_$(New-Guid).txt"
[System.IO.File]::WriteAllText($tokenFile, (gh auth token).Trim())
gcloud secrets versions add GITHUB_TOKEN `
  --data-file $tokenFile `
  --project prj-esp-demo-neuronus
Remove-Item $tokenFile -Force
```

Alternativa: PAT clásico dedicado en [github.com/settings/tokens](https://github.com/settings/tokens) con solo `read:packages`. Subirlo igual sustituyendo `gh auth token` por la lectura del valor.

#### `RESEND_API_KEY` (necesario en runtime para enviar emails)

API key de la cuenta Resend. Obtén una en [resend.com/api-keys](https://resend.com/api-keys).

**Bash:**
```bash
echo -n "<paste-resend-key>" | \
  gcloud secrets versions add RESEND_API_KEY \
    --data-file=- \
    --project=prj-esp-demo-neuronus
```

**PowerShell:**
```powershell
$keyFile = Join-Path $env:TEMP "resend_key_$(New-Guid).txt"
[System.IO.File]::WriteAllText($keyFile, "<paste-resend-key>")
gcloud secrets versions add RESEND_API_KEY `
  --data-file $keyFile `
  --project prj-esp-demo-neuronus
Remove-Item $keyFile -Force
```

#### Verificar

```bash
gcloud secrets versions list GITHUB_TOKEN --project=prj-esp-demo-neuronus
gcloud secrets versions list RESEND_API_KEY --project=prj-esp-demo-neuronus
```

Cada uno debe mostrar al menos una versión `ENABLED`.

### 6. Segundo `pulumi up` (éxito)

```bash
pulumi up
```

Outputs:

```
Outputs:
    cloudBuildServiceAccountEmail: "mifibra-demo-builder@prj-esp-demo-neuronus.iam.gserviceaccount.com"
    githubTokenSecretId          : "projects/…/secrets/GITHUB_TOKEN"
    imageRepository              : "europe-west1-docker.pkg.dev/prj-esp-demo-neuronus/demos-repository"
    runtimeSecretIds             : ["projects/…/secrets/RESEND_API_KEY"]
    serviceAccountEmail          : "mifibra-demo-sa@prj-esp-demo-neuronus.iam.gserviceaccount.com"
    serviceName                  : "mifibra-demo"
    serviceUrl                   : "https://mifibra-demo-<hash>-ew.a.run.app"
```

Abre `serviceUrl` en el navegador.

---

## Uso habitual

### Redesplegar tras cambios

```bash
cd iac
pulumi up
```

El paso `cloud-build` se re-ejecuta en cada `pulumi up` (`triggers: [Date.now()]`) y Cloud Run crea una nueva revisión.

### Rotar secretos

Mismos comandos que en el [paso 5](#5-rellenar-secretos). La próxima build/revisión usa `versions/latest`. Para forzar que el Cloud Run recoja el nuevo `RESEND_API_KEY` sin redeploy: `gcloud run services update mifibra-demo --region=europe-west1 --project=prj-esp-demo-neuronus` o un nuevo `pulumi up`.

### Ajustar recursos

Edita `Pulumi.prj-esp-demo-neuronus.yaml`:

```yaml
demo:cpu: "2"
demo:memory: 2Gi
demo:minInstances: "1"
demo:maxInstances: "10"
demo:concurrency: "80"
```

`pulumi up`. Si pones `minInstances > 0`, el código activa `cpuIdle: false` (CPU siempre activa).

### Ver logs

```bash
gcloud run services logs tail mifibra-demo \
  --region=europe-west1 --project=prj-esp-demo-neuronus
```

### Ver últimas builds

```bash
gcloud builds list --project=prj-esp-demo-neuronus --limit=5
gcloud beta builds log <BUILD_ID> --region=europe-west1 --project=prj-esp-demo-neuronus
```

---

## Multi-usuario

El estado vive en **Pulumi Cloud** bajo `neuronal-ai`. Cualquier miembro del stack puede desplegar si:

1. `pulumi login` (acceso al stack en `neuronal-ai`).
2. Credenciales GCP en `prj-esp-demo-neuronus` con los roles del apartado anterior.
3. `gcloud auth application-default login`.

Sin secretos cifrados en el stack → no hace falta compartir passphrase.

---

## Destruir

```bash
cd iac
pulumi destroy
```

Borra Cloud Run, SAs, bucket de staging, secretos y bindings IAM. **No** borra el Artifact Registry compartido (no lo gestiona este stack), las APIs (`disableOnDestroy: false`) ni el proyecto.

Solo eliminar el stack de Pulumi (sin tocar GCP):

```bash
pulumi stack rm neuronal-ai/mifibra-demo/prj-esp-demo-neuronus
```

---

## Troubleshooting

### `cloud-build` falla con `secret not found` o `403`
El secreto `GITHUB_TOKEN` no tiene versiones todavía. Vuelve al [paso 5](#5-rellenar-secretos).

### `npm ERR! 401 Unauthorized` o `403 permission_denied`
`GITHUB_TOKEN` inválido o sin scope `read:packages`. Refresca con `gh auth refresh -h github.com -s read:packages` y resube. Si persiste, usa un PAT clásico dedicado.

### Cloud Run devuelve `503` o el endpoint `/api/send-email` da 500 sobre Resend
- 503: la app tarda en arrancar — revisa logs.
- 500 con Resend: `RESEND_API_KEY` no está rellenado. Comprueba `gcloud secrets versions list RESEND_API_KEY`.

### `'us' violates constraint 'constraints/gcp.resourceLocations'`
La org policy prohíbe recursos fuera de EU. Esta IaC ya pasa `--region=europe-west1` y `--gcs-source-staging-dir` apuntando a un bucket EU. Si reaparece, verifica que el bucket `<project>-mifibra-demo-cloudbuild-staging` existe.

### `getRepository` falla con `repository not found`
El Artifact Registry `demos-repository` no existe. Ejecuta los comandos del apartado [Bootstrap](#bootstrap-una-sola-vez-por-proyecto).

### `pulumi preview` muestra cambios en `cloud-build` cada vez
Es intencional: `triggers: [Date.now()]` fuerza el rebuild en cada `up`.

---

## Ficheros

| Fichero | Descripción |
|---------|-------------|
| `Pulumi.yaml` | Metadata del proyecto Pulumi |
| `Pulumi.prj-esp-demo-neuronus.yaml` | Config del stack |
| `package.json` + `tsconfig.json` | Dependencias TS del programa Pulumi |
| `index.ts` | Programa Pulumi (parametrizado, compartido con otras demos) |
| `cloudbuild.yaml` | Build en Cloud Build con BuildKit + secret mount |
| `README.md` | Este fichero |

`Dockerfile`, `.dockerignore`, `.gcloudignore`, `.npmrc` viven en la raíz del demo (no en `iac/`) porque el contexto de build es la app Next.js.
