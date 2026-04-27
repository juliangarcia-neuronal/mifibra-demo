# MiFibra demo

Demo de contratación de fibra para MiFibra (Next.js 14, App Router) desplegada en **Google Cloud Run**.

URL de producción: https://mifibra-demo-7epjql3fua-ew.a.run.app

---

## Bajar el repo

```bash
git clone https://github.com/juliangarcia-neuronal/mifibra-demo.git
cd mifibra-demo
```

## Mergear la rama de IaC

La infraestructura como código vive en la rama `feat/cloud-run-iac`. Para integrarla en `main`:

### Vía Pull Request (recomendado)

```bash
gh pr create --base main --head feat/cloud-run-iac \
  --title "feat: Cloud Run IaC + Pulumi deploy pipeline" \
  --body "Migrates from Vercel to Cloud Run on prj-esp-demo-neuronus."
```

Revisión + merge desde la UI de GitHub.

### Merge directo (si tienes permisos y no usas PR)

```bash
git checkout main
git pull
git merge feat/cloud-run-iac
git push
```

---

## Desarrollo local

```bash
npm install
npm run dev      # http://localhost:3000
npm test         # vitest
```

> Para que `/api/send-email` funcione en local necesitas `RESEND_API_KEY` en un `.env.local`.

---

## Deploy desde tu máquina

### 1. Pre-requisitos

| Herramienta | Versión mínima | Comprobar |
|-------------|----------------|-----------|
| [gcloud CLI](https://cloud.google.com/sdk/docs/install) | 470+ | `gcloud --version` |
| [Pulumi CLI](https://www.pulumi.com/docs/install/) | 3.100+ | `pulumi version` |
| [Node.js](https://nodejs.org/) | 20+ | `node --version` |
| npm | 10+ | `npm --version` |

> No hace falta Docker — la build corre en Cloud Build.

### 2. Permisos necesarios

- **GCP**: `roles/owner` sobre `prj-esp-demo-neuronus` (o el bundle: `run.admin`, `artifactregistry.admin`, `cloudbuild.builds.editor`, `iam.serviceAccountAdmin`, `iam.serviceAccountUser`, `secretmanager.admin`, `serviceusage.serviceUsageAdmin`, `resourcemanager.projectIamAdmin`, `storage.admin`).
- **Pulumi Cloud**: pertenecer a la org `neuronal-ai` con acceso de escritura al stack `mifibra-demo`.

Si no los tienes, pide a un Owner del proyecto que ejecute:

```bash
gcloud projects add-iam-policy-binding prj-esp-demo-neuronus \
  --member=user:tu.email@neuronal.ai --role=roles/owner
```

### 3. Autenticación (una vez)

```bash
pulumi login
gcloud auth login
gcloud auth application-default login
gcloud auth application-default set-quota-project prj-esp-demo-neuronus
gcloud config set project prj-esp-demo-neuronus
```

### 4. Bootstrap del proyecto (una sola vez por proyecto, ya hecho)

> Solo si no existe aún `demos-repository` en Artifact Registry. Compruébalo con `gcloud artifacts repositories list --project=prj-esp-demo-neuronus`.

```bash
gcloud services enable \
  artifactregistry.googleapis.com \
  cloudbuild.googleapis.com \
  run.googleapis.com \
  secretmanager.googleapis.com \
  compute.googleapis.com \
  --project=prj-esp-demo-neuronus

gcloud artifacts repositories create demos-repository \
  --repository-format=docker \
  --location=europe-west1 \
  --project=prj-esp-demo-neuronus
```

### 5. Setup del stack (una sola vez por owner)

```bash
cd iac
npm install
pulumi stack select neuronal-ai/mifibra-demo/prj-esp-demo-neuronus
```

### 6. Despliegue

```bash
cd iac
pulumi up
```

Si es tu primer `pulumi up` y los secretos están vacíos, fallará. Rellénalos y vuelve a lanzar:

```bash
# GitHub PAT (read:packages para @neuronal-ai-org)
printf '%s' '<PAT>' | gcloud secrets versions add GITHUB_TOKEN \
  --data-file=- --project=prj-esp-demo-neuronus

# API key de Resend (resend.com/api-keys)
printf '%s' '<RESEND_API_KEY>' | gcloud secrets versions add RESEND_API_KEY \
  --data-file=- --project=prj-esp-demo-neuronus

pulumi up
```

Detalle completo de la IaC, troubleshooting y rotación de secretos en [iac/README.md](iac/README.md).

---

## Estructura

```
mifibra-demo/
├── app/                   # Next.js App Router
├── components/
├── lib/
├── public/
├── Dockerfile             # Multi-stage Next.js standalone
├── .npmrc                 # Registro de @neuronal-ai-org (auth via $GITHUB_TOKEN)
├── next.config.mjs        # output: 'standalone'
└── iac/                   # Pulumi (TypeScript) → Cloud Run
```
