import * as cdk from "aws-cdk-lib";
import { Construct } from "constructs";
import * as elasticbeanstalk from "aws-cdk-lib/aws-elasticbeanstalk";
import * as iam from "aws-cdk-lib/aws-iam";
import * as s3assets from "aws-cdk-lib/aws-s3-assets";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import * as s3 from "aws-cdk-lib/aws-s3";

type BalancerType = "shared"; // we only support shared in this example

export class N8nStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // --------- CONFIG YOU SHOULD SET VIA ENV -----------
    const service = process.env.SERVICE ?? "n8n";
    const stage = process.env.STAGE ?? "prod";
    const applicationName = `${service}App`;
    const envName = `${service}-${stage}-Beanstalk`;
    const balancerType: BalancerType = "shared";

    // Your existing infra bits (from your other stack)
    const albListenerArn =
      "arn:aws:elasticloadbalancing:us-west-2:624352856240:listener/app/CdkSt-ALBAE-TY4Y58OSGAW6/a2de493843279057/215a218362d29184";
    const albArn =
      "arn:aws:elasticloadbalancing:us-west-2:624352856240:loadbalancer/app/CdkSt-ALBAE-TY4Y58OSGAW6/a2de493843279057";
    const vpcId = "vpc-0e6715739637fe7b6";
    const subnets = ["subnet-0b1b73bc22b942bd6", "subnet-0175f4dc508089edb"];

    // --------- EB APP ZIP (hooks + Procfile) -----------
    // Place the small bundle described below in ./n8n-eb (next section).
    const ebBundle = new s3assets.Asset(this, "N8nEbBundle", {
      path: `${__dirname}/../../n8n-eb`,
    });

    // --------- S3 bucket (optional internal bucket) ----
    const internalBucket = new s3.Bucket(this, "InternalS3Bucket", {
      versioned: false,
    });

    // --------- Secrets for n8n security ----------------
    // n8n strongly recommends an encryption key and (optionally) basic auth.
    const encryptionSecret = new secretsmanager.Secret(this, "N8nEncryptionKey", {
      description: "n8n ENCRYPTION_KEY",
      generateSecretString: { passwordLength: 32 },
    });

    const basicAuthPassword = new secretsmanager.Secret(this, "N8nBasicAuthPassword", {
      description: "n8n BASIC_AUTH password",
      generateSecretString: { passwordLength: 24 },
    });

    // --------- Instance role / profile -----------------
    const beanstalkIamRole = new iam.Role(this, "BeanstalkEc2Role", {
      assumedBy: new iam.ServicePrincipal("ec2.amazonaws.com"),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName("AWSElasticBeanstalkWebTier"),
      ],
    });

    // Grant read access to secrets for the EC2 role
    encryptionSecret.grantRead(beanstalkIamRole);
    basicAuthPassword.grantRead(beanstalkIamRole);

    internalBucket.grantReadWrite(beanstalkIamRole);

    // EB needs to pull the app zip from its "elasticbeanstalk-*" buckets
    beanstalkIamRole.addToPolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: ["s3:Get*", "s3:List*", "s3:PutObject"],
        resources: [
          "arn:aws:s3:::elasticbeanstalk-*",
          "arn:aws:s3:::elasticbeanstalk-*/*",
        ],
      })
    );

    const beanstalkInstanceProfile = new iam.CfnInstanceProfile(
      this,
      "BeanstalkInstanceProfile",
      { roles: [beanstalkIamRole.roleName] }
    );

    // --------- EB Application / Version ----------------
    const app = new elasticbeanstalk.CfnApplication(this, "N8nApplication", {
      applicationName,
    });

    const appVersion = new elasticbeanstalk.CfnApplicationVersion(
      this,
      "N8nAppVersion",
      {
        applicationName,
        sourceBundle: {
          s3Bucket: ebBundle.s3BucketName,
          s3Key: ebBundle.s3ObjectKey,
        },
      }
    );
    appVersion.addDependency(app);

    // --------- EB Option Settings ----------------------
    const sharedLbSettings: elasticbeanstalk.CfnEnvironment.OptionSettingProperty[] =
      [
        { namespace: "aws:elasticbeanstalk:environment", optionName: "EnvironmentType", value: "LoadBalanced" },
        { namespace: "aws:elasticbeanstalk:environment", optionName: "LoadBalancerType", value: "application" },
        { namespace: "aws:elasticbeanstalk:environment", optionName: "LoadBalancerIsShared", value: "true" },
        { namespace: "aws:elbv2:loadbalancer", optionName: "SharedLoadBalancer", value: albArn },
        { namespace: "aws:ec2:vpc", optionName: "VPCId", value: vpcId },
        { namespace: "aws:ec2:vpc", optionName: "Subnets", value: subnets.join(",") },

        // Listener rule for n8n.heyferrante.com
        { namespace: "aws:elbv2:listener:443", optionName: "Rules", value: "N8nHostRule" },
        { namespace: "aws:elbv2:listenerrule:N8nHostRule", optionName: "HostHeaders", value: "n8n.heyferrante.com" },
        { namespace: "aws:elbv2:listenerrule:N8nHostRule", optionName: "Priority", value: "1" },
      ];

    const optionSettings: elasticbeanstalk.CfnEnvironment.OptionSettingProperty[] =
      [
        // Compute
        { namespace: "aws:autoscaling:launchconfiguration", optionName: "InstanceType", value: "t3.small" },
        { namespace: "aws:autoscaling:launchconfiguration", optionName: "IamInstanceProfile", value: beanstalkInstanceProfile.attrArn },
        { namespace: "aws:autoscaling:asg", optionName: "MinSize", value: "1" },
        { namespace: "aws:autoscaling:asg", optionName: "MaxSize", value: "1" },

        // SSH key (optional, match your other envs)
        { namespace: "aws:autoscaling:launchconfiguration", optionName: "EC2KeyName", value: "mfmain" },

        // --------- Attach extra EBS volume for n8n data ----------
        // Creates a NEW 100GiB gp3 volume at /dev/sdh. We'll format+mount it in a hook.
        // Syntax documented in AWS EB blog (BlockDeviceMappings). 
        // Example: "/dev/sdh=:100" => new 100GiB volume on /dev/sdh
        { namespace: "aws:autoscaling:launchconfiguration", optionName: "BlockDeviceMappings", value: "/dev/sdh=:100" },

        // --------- Environment vars for n8n ----------------------
        // EB Node.js expects your app to bind to PORT:
        { namespace: "aws:elasticbeanstalk:application:environment", optionName: "PORT", value: "8080" },
        { namespace: "aws:elasticbeanstalk:application:environment", optionName: "N8N_PORT", value: "8080" },

        // Secure reverse-proxy configuration
        { namespace: "aws:elasticbeanstalk:application:environment", optionName: "N8N_HOST", value: "n8n.heyferrante.com" },
        { namespace: "aws:elasticbeanstalk:application:environment", optionName: "N8N_PROTOCOL", value: "https" },
        { namespace: "aws:elasticbeanstalk:application:environment", optionName: "WEBHOOK_URL", value: "https://n8n.heyferrante.com/" },
        { namespace: "aws:elasticbeanstalk:application:environment", optionName: "N8N_PROXY_HOPS", value: "1" },

        // Your existing prefs (tightened)
        { namespace: "aws:elasticbeanstalk:application:environment", optionName: "N8N_SECURE_COOKIE", value: "true" },
        { namespace: "aws:elasticbeanstalk:application:environment", optionName: "N8N_PAYLOAD_SIZE_MAX", value: "268435456" },
        { namespace: "aws:elasticbeanstalk:application:environment", optionName: "NO_PROXY", value: "localhost,llm.heyferrante.com,host.docker.internal" },

        // Basic auth (user in plain env; password from Secrets Manager)
        { namespace: "aws:elasticbeanstalk:application:environment", optionName: "N8N_BASIC_AUTH_ACTIVE", value: "true" },
        { namespace: "aws:elasticbeanstalk:application:environment", optionName: "N8N_BASIC_AUTH_USER", value: "admin" },

        // Bucket passthrough (optional)
        { namespace: "aws:elasticbeanstalk:application:environment", optionName: "INTERNAL_S3_BUCKET_NAME", value: internalBucket.bucketName },

        // Pull selected variables from Secrets Manager (AL2023 supports this namespace)
        // These become process env vars at runtime.
        { namespace: "aws:elasticbeanstalk:application:environmentsecrets", optionName: "N8N_ENCRYPTION_KEY", value: encryptionSecret.secretArn },
        { namespace: "aws:elasticbeanstalk:application:environmentsecrets", optionName: "N8N_BASIC_AUTH_PASSWORD", value: basicAuthPassword.secretArn },

        // Shared ALB wiring
        ...sharedLbSettings,
      ];

    // --------- EB Environment --------------------------
    const env = new elasticbeanstalk.CfnEnvironment(this, "N8nEnvironment", {
      environmentName: envName,
      applicationName: app.applicationName || applicationName,
      solutionStackName: "64bit Amazon Linux 2023 v6.6.4 running Node.js 22",
      optionSettings,
      versionLabel: appVersion.ref,
    });

    env.addDependency(beanstalkInstanceProfile);

    // (Optional) show you the listener ARN you used—stick with existing shared rule configuration on your side.
    // If you want to programmatically add an ALB rule like your other stack does via elbv2, you can,
    // but since you're already using shared-LB option settings above, it’s not necessary here.
  }
}
