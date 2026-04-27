import * as command from '@pulumi/command';
import * as gcp from '@pulumi/gcp';
import * as pulumi from '@pulumi/pulumi';

// ============================================
// Config
// ============================================
const gcpConfig = new pulumi.Config('gcp');
const region = gcpConfig.require('region');
const project = gcpConfig.require('project');

const repositoryConfig = new pulumi.Config('repository');
const repositoryId = repositoryConfig.require('id');

const demo = new pulumi.Config('demo');
const demoName = demo.require('name');
const imageName = demo.require('image-name');
const appPath = demo.require('app-path');
const containerPort = parseInt(demo.require('containerPort'));
const cpu = demo.require('cpu');
const memory = demo.require('memory');
const concurrency = parseInt(demo.require('concurrency'));
const minInstances = parseInt(demo.require('minInstances'));
const maxInstances = parseInt(demo.require('maxInstances'));
const buildTimeGithubToken = demo.getBoolean('buildTimeGithubToken') ?? false;
const runtimeSecrets = (demo.get('runtimeSecrets') ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter((s) => s.length > 0);

const provider = new gcp.Provider('gcp-provider', { region, project });

// ============================================
// APIs (idempotent across stacks in the same project)
// ============================================
const artifactRegistryApi = new gcp.projects.Service(
  'artifactregistry-api',
  { service: 'artifactregistry.googleapis.com', disableOnDestroy: false },
  { provider },
);

const cloudBuildApi = new gcp.projects.Service(
  'cloudbuild-api',
  { service: 'cloudbuild.googleapis.com', disableOnDestroy: false },
  { provider },
);

const cloudRunApi = new gcp.projects.Service(
  'run-api',
  { service: 'run.googleapis.com', disableOnDestroy: false },
  { provider },
);

const secretManagerApi = new gcp.projects.Service(
  'secretmanager-api',
  { service: 'secretmanager.googleapis.com', disableOnDestroy: false },
  { provider },
);

// ============================================
// Artifact Registry (shared, created once outside Pulumi — see README)
// ============================================
const repository = gcp.artifactregistry.getRepositoryOutput(
  { repositoryId, location: region, project },
  { provider },
);
const repoUrl = pulumi.concat(
  region,
  '-docker.pkg.dev/',
  project,
  '/',
  repository.repositoryId,
);

// ============================================
// Cloud Build Service Account (per demo)
// ============================================
const cloudBuildSA = new gcp.serviceaccount.Account(
  'cloud-build-sa',
  {
    accountId: `${demoName}-builder`,
    displayName: `Cloud Build SA for ${demoName}`,
  },
  { provider },
);

const cloudBuildSAMember = pulumi.interpolate`serviceAccount:${cloudBuildSA.email}`;
const cloudBuildSAResource = pulumi.interpolate`projects/${project}/serviceAccounts/${cloudBuildSA.email}`;

const cbBuilderRole = new gcp.projects.IAMMember(
  'cb-builder',
  {
    project,
    role: 'roles/cloudbuild.builds.builder',
    member: cloudBuildSAMember,
  },
  { provider, dependsOn: [cloudBuildApi] },
);

const cbArtifactWriter = new gcp.projects.IAMMember(
  'cb-artifact-writer',
  {
    project,
    role: 'roles/artifactregistry.writer',
    member: cloudBuildSAMember,
  },
  { provider, dependsOn: [artifactRegistryApi] },
);

const cbLogsWriter = new gcp.projects.IAMMember(
  'cb-logs-writer',
  {
    project,
    role: 'roles/logging.logWriter',
    member: cloudBuildSAMember,
  },
  { provider },
);

// ============================================
// Build-time GITHUB_TOKEN secret (only if this demo installs @neuronal-ai-org/* packages)
// ============================================
const githubTokenSecret = buildTimeGithubToken
  ? new gcp.secretmanager.Secret(
      'github-token-secret',
      {
        secretId: 'GITHUB_TOKEN',
        replication: { userManaged: { replicas: [{ location: region }] } },
      },
      { provider, dependsOn: [secretManagerApi] },
    )
  : undefined;

const cbSecretAccess = githubTokenSecret
  ? new gcp.secretmanager.SecretIamMember(
      'cb-secret-access',
      {
        secretId: githubTokenSecret.id,
        role: 'roles/secretmanager.secretAccessor',
        member: cloudBuildSAMember,
      },
      { provider },
    )
  : undefined;

// ============================================
// Regional staging bucket for Cloud Build
// (avoids default US bucket — required by gcp.resourceLocations org policy)
// ============================================
const buildStagingBucket = new gcp.storage.Bucket(
  'cb-staging',
  {
    name: pulumi.interpolate`${project}-${demoName}-cloudbuild-staging`,
    location: region,
    uniformBucketLevelAccess: true,
    forceDestroy: true,
  },
  { provider },
);

const cbStagingAccess = new gcp.storage.BucketIAMMember(
  'cb-staging-access',
  {
    bucket: buildStagingBucket.name,
    role: 'roles/storage.objectAdmin',
    member: cloudBuildSAMember,
  },
  { provider },
);

// ============================================
// Build image via Cloud Build (regional)
// ============================================
const imageTag = pulumi.interpolate`${repoUrl}/${imageName}:latest`;

const buildDeps: pulumi.Resource[] = [
  cloudBuildApi,
  cloudBuildSA,
  cbBuilderRole,
  cbArtifactWriter,
  cbLogsWriter,
  buildStagingBucket,
  cbStagingAccess,
];
if (cbSecretAccess) buildDeps.push(cbSecretAccess);

const buildCmd = new command.local.Command(
  'cloud-build',
  {
    create: pulumi.interpolate`gcloud builds submit ${appPath} --config=cloudbuild.yaml --substitutions=_IMAGE=${imageTag} --service-account=${cloudBuildSAResource} --region=${region} --gcs-source-staging-dir=gs://${buildStagingBucket.name}/source --project=${project} --format=json`,
    triggers: [Date.now().toString()],
  },
  { dependsOn: buildDeps },
);

const imageDigest = buildCmd.stdout.apply((s) => {
  const jsonStart = s.search(/[\{\[]/);
  if (jsonStart < 0) {
    throw new Error(`No JSON found in gcloud builds submit output: ${s.slice(0, 500)}`);
  }
  const parsed = JSON.parse(s.slice(jsonStart));
  const digest = parsed?.results?.images?.[0]?.digest;
  if (!digest) {
    throw new Error(`No image digest in build result: ${JSON.stringify(parsed).slice(0, 500)}`);
  }
  return digest as string;
});
const imageRef = pulumi.interpolate`${repoUrl}/${imageName}@${imageDigest}`;

// ============================================
// Cloud Run Service Account (per demo)
// ============================================
const serviceAccount = new gcp.serviceaccount.Account(
  'demo-sa',
  {
    accountId: `${demoName}-sa`,
    displayName: `Service Account for ${demoName} Cloud Run`,
  },
  { provider },
);

const runLogsWriterBinding = new gcp.projects.IAMMember(
  'demo-logs-writer',
  {
    project,
    role: 'roles/logging.logWriter',
    member: pulumi.interpolate`serviceAccount:${serviceAccount.email}`,
  },
  { provider },
);

// ============================================
// Runtime secrets (per demo)
// Each entry creates an empty Secret Manager secret + grants the runtime SA access.
// The actual value must be uploaded with `gcloud secrets versions add` after the first `pulumi up`.
// ============================================
type RuntimeSecret = {
  name: string;
  secret: gcp.secretmanager.Secret;
  iam: gcp.secretmanager.SecretIamMember;
};

const runtimeSecretResources: RuntimeSecret[] = runtimeSecrets.map((name) => {
  const secret = new gcp.secretmanager.Secret(
    `runtime-secret-${name.toLowerCase()}`,
    {
      secretId: name,
      replication: { userManaged: { replicas: [{ location: region }] } },
    },
    { provider, dependsOn: [secretManagerApi] },
  );
  const iam = new gcp.secretmanager.SecretIamMember(
    `runtime-secret-${name.toLowerCase()}-access`,
    {
      secretId: secret.id,
      role: 'roles/secretmanager.secretAccessor',
      member: pulumi.interpolate`serviceAccount:${serviceAccount.email}`,
    },
    { provider },
  );
  return { name, secret, iam };
});

const runtimeSecretEnvs = runtimeSecretResources.map((rs) => ({
  name: rs.name,
  valueSource: {
    secretKeyRef: {
      secret: rs.secret.secretId,
      version: 'latest',
    },
  },
}));

// ============================================
// Cloud Run Service
// ============================================
const cloudRunService = new gcp.cloudrunv2.Service(
  'demo-service',
  {
    name: demoName,
    location: region,
    deletionProtection: false,
    ingress: 'INGRESS_TRAFFIC_ALL',
    template: {
      serviceAccount: serviceAccount.email,
      scaling: {
        minInstanceCount: minInstances,
        maxInstanceCount: maxInstances,
      },
      containers: [
        {
          image: imageRef,
          ports: { containerPort, name: 'http1' },
          resources: {
            limits: { cpu, memory },
            cpuIdle: minInstances === 0,
            startupCpuBoost: true,
          },
          envs: [
            { name: 'NODE_ENV', value: 'production' },
            { name: 'HOST', value: '0.0.0.0' },
            ...runtimeSecretEnvs,
          ],
          startupProbe: {
            initialDelaySeconds: 0,
            timeoutSeconds: 3,
            periodSeconds: 10,
            failureThreshold: 20,
            tcpSocket: { port: containerPort },
          },
        },
      ],
      maxInstanceRequestConcurrency: concurrency,
    },
  },
  {
    provider,
    dependsOn: [
      buildCmd,
      serviceAccount,
      runLogsWriterBinding,
      cloudRunApi,
      ...runtimeSecretResources.map((rs) => rs.iam),
    ],
  },
);

// ============================================
// Public access
// ============================================
new gcp.cloudrunv2.ServiceIamMember(
  'demo-no-auth',
  {
    name: cloudRunService.name,
    location: region,
    role: 'roles/run.invoker',
    member: 'allUsers',
  },
  { provider },
);

// ============================================
// Exports
// ============================================
export const serviceUrl = cloudRunService.uri;
export const serviceName = cloudRunService.name;
export const serviceAccountEmail = serviceAccount.email;
export const cloudBuildServiceAccountEmail = cloudBuildSA.email;
export const imageRepository = repoUrl;
export const githubTokenSecretId = githubTokenSecret?.id;
export const runtimeSecretIds = runtimeSecretResources.map((rs) => rs.secret.id);

pulumi.log.info(`${demoName} IaC`);
pulumi.log.info(`  project : ${project}`);
pulumi.log.info(`  region  : ${region}`);
