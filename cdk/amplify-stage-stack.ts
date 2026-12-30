import * as fs from 'fs';
import * as path from 'path';
import * as amplify from '@aws-cdk/aws-amplify-alpha';
import * as cdk from 'aws-cdk-lib';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as route53 from 'aws-cdk-lib/aws-route53';
import * as targets from 'aws-cdk-lib/aws-route53-targets';
import * as ssm from 'aws-cdk-lib/aws-ssm';

const ALLIANCE_USER_POOL_ID = 'us-east-1_d3eK6SYpI';
const ALLIANCE_WILDCARD_CERT_ARN =
  'arn:aws:acm:us-east-1:100225593120:certificate/047a56a2-09dd-4857-9f28-32d23650d4da';
const ALLIANCE_HOSTED_ZONE_ID = 'Z3IZ3D6V94JEC2';
const ALLIANCE_PRIVATE_HOSTED_ZONE_ID = 'Z007692222A6W93AZVSPD';
const STAGE_DOMAIN_NAME = 'stage.alliancegenome.org';

export class AmplifyStageStack extends cdk.Stack {
  constructor(scope: cdk.App, id: string, props: cdk.StackProps) {
    super(scope, id, props);

    cdk.Tags.of(this).add('Team', 'shared');
    cdk.Tags.of(this).add('Project', 'stage');

    /*
  REWRITE					Rewrite (200).
  PERMANENT_REDIRECT	Permanent redirect (301).
  TEMPORARY_REDIRECT	Temporary redirect (302).
  NOT_FOUND				Not found (404).
  NOT_FOUND_REWRITE		Not found rewrite (404).
*/

    const stage_paths = [
      {
        source: '/api/<*>',
        target: 'https://stage-api.alliancegenome.org/api/<*>',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/jbrowse2',
        target: 'https://stage.alliancegenome.org/jbrowse2/',
        status: amplify.RedirectStatus.PERMANENT_REDIRECT,
      },
      {
        source: '/jbrowse2/',
        target: 'https://stage.dgaayxgqoarxf.amplifyapp.com/',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/jbrowse2/<*>',
        target: 'https://stage.dgaayxgqoarxf.amplifyapp.com/<*>',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/jbrowsedata/XenBaseXTJBrowse/<*>',
        target: 'https://jbrowse.xenbase.org/XenJBrowse/data/xt10_0/<*>',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/jbrowsedata/XenBaseXLJBrowse/<*>',
        target: 'https://jbrowse.xenbase.org/XenJBrowse/data/xl10_1/<*>',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/jbrowsedata/XenBaseData/<*>',
        target: 'https://jbrowse.xenbase.org/XenJBrowse/<*>',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/jbrowsedata/RGDJBrowse/<*>',
        target: 'https://rgd.mcw.edu/jbrowse2/<*>',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/jbrowsedata/XenBaseBigFtp/<*>',
        target: 'https://bigftp.xenbase.org/pub/xenbase/genomics/<*>',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/jbrowse/worms/protein',
        target: 'https://stage.alliancegenome.org/jbrowse/worms/protein/',
        status: amplify.RedirectStatus.PERMANENT_REDIRECT,
      },
      {
        source: '/jbrowse/worms/protein/',
        target: 'https://staging.djgvd7iswt7yy.amplifyapp.com/',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/jbrowse/worms/protein/<*>',
        target: 'https://staging.djgvd7iswt7yy.amplifyapp.com/<*>',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/jbrowse/worms/jbrowse-simple',
        target: 'https://stage.alliancegenome.org/jbrowse/worms/jbrowse-simple/',
        status: amplify.RedirectStatus.PERMANENT_REDIRECT,
      },
      {
        source: '/jbrowse/worms/jbrowse-simple/',
        target: 'https://staging.d341oo3yism9gt.amplifyapp.com/jbrowse-simple/',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/jbrowse/worms/jbrowse-simple/<*>',
        target: 'https://staging.d341oo3yism9gt.amplifyapp.com/jbrowse-simple/<*>',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/jbrowse/worms/jbrowse',
        target: 'https://stage.alliancegenome.org/jbrowse/worms/jbrowse/',
        status: amplify.RedirectStatus.PERMANENT_REDIRECT,
      },
      {
        source: '/jbrowse/worms/jbrowse/',
        target: 'https://staging.d341oo3yism9gt.amplifyapp.com/jbrowse/',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/jbrowse/worms/jbrowse/<*>',
        target: 'https://staging.d341oo3yism9gt.amplifyapp.com/jbrowse/<*>',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/jbrowse/worms/jbrowse2',
        target: 'https://stage.alliancegenome.org/jbrowse/worms/jbrowse2/',
        status: amplify.RedirectStatus.PERMANENT_REDIRECT,
      },
      {
        source: '/jbrowse/worms/jbrowse2/',
        target: 'https://staging.d2jjb0xowet5mr.amplifyapp.com/',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/jbrowse/worms/jbrowse2/<*>',
        target: 'https://staging.d2jjb0xowet5mr.amplifyapp.com/<*>',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/agr_simplemine.cgi',
        target: 'https://caltech-curation.textpressolab.com/pub/cgi-bin/forms/agr_simplemine.cgi',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/download/',
        target: 'https://stage-api.alliancegenome.org/downloads',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/download/<*>',
        target: 'https://stage-api.alliancegenome.org/download/<*>',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/swagger-ui',
        target: 'https://stage-api.alliancegenome.org/swagger-ui',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/swagger-ui/',
        target: 'https://stage-api.alliancegenome.org/swagger-ui/',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/swagger-ui/<*>',
        target: 'https://stage-api.alliancegenome.org/swagger-ui/<*>',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/openapi',
        target: 'https://stage-api.alliancegenome.org/openapi',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/pavi',
        target: 'https://pavi.alliancegenome.org/pavi/',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/pavi/',
        target: 'https://pavi.alliancegenome.org/pavi/',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/pavi/<*>',
        target: 'https://pavi.alliancegenome.org/pavi/<*>',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/alliancemine',
        target: 'https://stage.alliancegenome.org/alliancemine/',
        status: amplify.RedirectStatus.PERMANENT_REDIRECT,
      },
      {
        source: '/alliancemine/',
        target: 'https://stage-alliancemine.alliancegenome.org/alliancemine/',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/alliancemine/<*>',
        target: 'https://stage-alliancemine.alliancegenome.org/alliancemine/<*>',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/bluegenes',
        target: 'https://stage.alliancegenome.org/bluegenes/alliancemine',
        status: amplify.RedirectStatus.PERMANENT_REDIRECT,
      },
      {
        source: '/bluegenes/',
        target: 'https://stage.alliancegenome.org/bluegenes/alliancemine',
        status: amplify.RedirectStatus.PERMANENT_REDIRECT,
      },
      {
        source: '/bluegenes/<*>',
        target: 'https://stage-alliancemine.alliancegenome.org:444/bluegenes/<*>',
        status: amplify.RedirectStatus.REWRITE,
      },

      {
        source: '/textpresso/sgd',
        target: 'https://stage.alliancegenome.org/textpresso/sgd/tpc',
        status: amplify.RedirectStatus.PERMANENT_REDIRECT,
      },
      {
        source: '/textpresso/sgd/',
        target: 'https://stage.alliancegenome.org/textpresso/sgd/tpc',
        status: amplify.RedirectStatus.PERMANENT_REDIRECT,
      },
      {
        source: '/textpresso/sgd/<*>',
        target: 'https://sgd-textpresso.alliancegenome.org/<*>',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/textpresso/wb',
        target: 'https://stage.alliancegenome.org/textpresso/wb/tpc',
        status: amplify.RedirectStatus.PERMANENT_REDIRECT,
      },
      {
        source: '/textpresso/wb/',
        target: 'https://stage.alliancegenome.org/textpresso/wb/tpc',
        status: amplify.RedirectStatus.PERMANENT_REDIRECT,
      },
      {
        source: '/textpresso/wb/<*>',
        target: 'https://wb-textpresso.alliancegenome.org/<*>',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/textpresso/mgi',
        target: 'https://stage.alliancegenome.org/textpresso/mgi/tpc',
        status: amplify.RedirectStatus.PERMANENT_REDIRECT,
      },
      {
        source: '/textpresso/mgi/',
        target: 'https://stage.alliancegenome.org/textpresso/mgi/tpc',
        status: amplify.RedirectStatus.PERMANENT_REDIRECT,
      },
      {
        source: '/textpresso/mgi/<*>',
        target: 'https://mgi-textpresso.alliancegenome.org/<*>',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/textpresso/zfin',
        target: 'https://stage.alliancegenome.org/textpresso/zfin/tpc',
        status: amplify.RedirectStatus.PERMANENT_REDIRECT,
      },
      {
        source: '/textpresso/zfin/',
        target: 'https://stage.alliancegenome.org/textpresso/zfin/tpc',
        status: amplify.RedirectStatus.PERMANENT_REDIRECT,
      },
      {
        source: '/textpresso/zfin/<*>',
        target: 'https://zfin-textpresso.alliancegenome.org/<*>',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/textpresso/fb',
        target: 'https://stage.alliancegenome.org/textpresso/fb/tpc',
        status: amplify.RedirectStatus.PERMANENT_REDIRECT,
      },
      {
        source: '/textpresso/fb/',
        target: 'https://stage.alliancegenome.org/textpresso/fb/tpc',
        status: amplify.RedirectStatus.PERMANENT_REDIRECT,
      },
      {
        source: '/textpresso/fb/<*>',
        target: 'https://fb-textpresso.alliancegenome.org/<*>',
        status: amplify.RedirectStatus.REWRITE,
      },

      {
        source: '/blast',
        target: 'https://stage.alliancegenome.org/blastservice',
        status: amplify.RedirectStatus.PERMANENT_REDIRECT,
      },
      {
        source: '/blast/',
        target: 'https://stage.alliancegenome.org/blastservice',
        status: amplify.RedirectStatus.PERMANENT_REDIRECT,
      },
      {
        source: '/blast/<*>',
        target: 'https://blast.alliancegenome.org/blast/<*>',
        status: amplify.RedirectStatus.REWRITE,
      },

      {
        source: '/spell/sgd',
        target: 'https://stage.alliancegenome.org/spell/sgd/',
        status: amplify.RedirectStatus.PERMANENT_REDIRECT,
      },
      {
        source: '/spell/wb',
        target: 'https://stage.alliancegenome.org/spell/wb/',
        status: amplify.RedirectStatus.PERMANENT_REDIRECT,
      },
      {
        source: '/spell/SGD',
        target: 'https://stage.alliancegenome.org/spell/sgd/',
        status: amplify.RedirectStatus.PERMANENT_REDIRECT,
      },
      {
        source: '/spell/SGD/',
        target: 'https://stage.alliancegenome.org/spell/sgd/',
        status: amplify.RedirectStatus.PERMANENT_REDIRECT,
      },
      {
        source: '/spell/SGD/<*>',
        target: 'https://stage.alliancegenome.org/spell/sgd/<*>',
        status: amplify.RedirectStatus.PERMANENT_REDIRECT,
      },
      {
        source: '/spell/WB',
        target: 'https://stage.alliancegenome.org/spell/wb/',
        status: amplify.RedirectStatus.PERMANENT_REDIRECT,
      },
      {
        source: '/spell/WB/',
        target: 'https://stage.alliancegenome.org/spell/wb/',
        status: amplify.RedirectStatus.PERMANENT_REDIRECT,
      },
      {
        source: '/spell/WB/<*>',
        target: 'https://stage.alliancegenome.org/spell/wb/<*>',
        status: amplify.RedirectStatus.PERMANENT_REDIRECT,
      },
      {
        source: '/spell/sgd/',
        target: 'https://sgd-spell.alliancegenome.org/spell/sgd/',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/spell/sgd/<*>',
        target: 'https://sgd-spell.alliancegenome.org/spell/sgd/<*>',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/spell/wb/',
        target: 'https://wb-spell.alliancegenome.org/spell/wb/',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/spell/wb/<*>',
        target: 'https://wb-spell.alliancegenome.org/spell/wb/<*>',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/spell/<*>',
        target: 'https://sgd-spell.alliancegenome.org/spell/<*>',
        status: amplify.RedirectStatus.REWRITE,
      },

      {
        source: '/gene-list-explorer',
        target: 'https://stage.alliancegenome.org/gene-list-explorer/',
        status: amplify.RedirectStatus.PERMANENT_REDIRECT,
      },
      {
        source: '/gene-list-explorer/',
        target: 'https://sgd-spell.alliancegenome.org/gene-list-explorer/',
        status: amplify.RedirectStatus.REWRITE,
      },
      {
        source: '/gene-list-explorer/<*>',
        target: 'https://sgd-spell.alliancegenome.org/gene-list-explorer/<*>',
        status: amplify.RedirectStatus.REWRITE,
      },

      { source: '/<*>', target: '/index.html', status: amplify.RedirectStatus.NOT_FOUND_REWRITE },
      { source: '</^[^.]+$/>', target: '/index.html', status: amplify.RedirectStatus.REWRITE },
    ];

    const amplifyApp = new amplify.App(this, 'agr-ui-stage', {
      sourceCodeProvider: new amplify.GitHubSourceCodeProvider({
        owner: 'alliance-genome',
        repository: 'agr_ui',
        oauthToken: cdk.SecretValue.secretsManager('GithubOauthDevopsToken'),
      }),
      autoBranchCreation: {
        patterns: ['SCRUM-*', 'hotfix/*', 'hotfix-*', 'develop/*', 'feature/*'],
      },
      autoBranchDeletion: true,
      environmentVariables: {
        API_URL: `https://${STAGE_DOMAIN_NAME}`,
      },
      role: iam.Role.fromRoleArn(this, 'AmplifyALBRole', 'arn:aws:iam::100225593120:role/StageAmplifyRole'),
    });

    const stage = amplifyApp.addBranch('stage', { autoBuild: true, branchName: 'stage', stage: 'PRODUCTION' });

    for (const rule of stage_paths) {
      amplifyApp.addCustomRule({
        source: rule.source,
        target: rule.target,
        status: rule.status,
      });
    }

    // Cognito PKCE app client for stage.alliancegenome.org (90-day refresh sessions).
    const userPool = cognito.UserPool.fromUserPoolId(this, 'AllianceUserPool', ALLIANCE_USER_POOL_ID);
    const stageAuthClient = new cognito.UserPoolClient(this, 'StageEdgeAuthClient', {
      userPool,
      userPoolClientName: 'agr-ui-stage-edge',
      generateSecret: false,
      oAuth: {
        flows: { authorizationCodeGrant: true },
        scopes: [cognito.OAuthScope.OPENID, cognito.OAuthScope.EMAIL, cognito.OAuthScope.PROFILE],
        callbackUrls: [`https://${STAGE_DOMAIN_NAME}/_auth/callback`],
        logoutUrls: [`https://${STAGE_DOMAIN_NAME}/`],
      },
      supportedIdentityProviders: [cognito.UserPoolClientIdentityProvider.COGNITO],
      idTokenValidity: cdk.Duration.hours(24),
      accessTokenValidity: cdk.Duration.hours(24),
      refreshTokenValidity: cdk.Duration.days(90),
      enableTokenRevocation: true,
      preventUserExistenceErrors: true,
    });

    // Publish the client ID to SSM so Lambda@Edge (which cannot use env vars) can load it at runtime.
    const clientIdParam = new ssm.StringParameter(this, 'StageEdgeAuthClientIdParam', {
      parameterName: '/agr-ui-stage/edge-auth-client-id',
      stringValue: stageAuthClient.userPoolClientId,
      description: 'Cognito App Client ID used by stage.alliancegenome.org Lambda@Edge auth',
    });

    const edgeAuthRole = new iam.Role(this, 'StageEdgeAuthRole', {
      assumedBy: new iam.CompositePrincipal(
        new iam.ServicePrincipal('lambda.amazonaws.com'),
        new iam.ServicePrincipal('edgelambda.amazonaws.com')
      ),
      managedPolicies: [iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AWSLambdaBasicExecutionRole')],
    });
    edgeAuthRole.addToPolicy(
      new iam.PolicyStatement({
        actions: ['ssm:GetParameters'],
        resources: [
          cdk.Stack.of(this).formatArn({
            service: 'ssm',
            region: 'us-east-1',
            resource: 'parameter',
            resourceName: 'agr-ui-stage/*',
          }),
        ],
      })
    );
    edgeAuthRole.addToPolicy(
      new iam.PolicyStatement({
        actions: ['kms:Decrypt'],
        resources: ['*'],
        conditions: {
          StringEquals: {
            'kms:ViaService': 'ssm.us-east-1.amazonaws.com',
          },
        },
      })
    );

    const edgeAuthFn = new lambda.Function(this, 'StageEdgeAuthFunction', {
      runtime: lambda.Runtime.NODEJS_22_X,
      handler: 'index.handler',
      role: edgeAuthRole,
      timeout: cdk.Duration.seconds(5),
      memorySize: 128,
      currentVersionOptions: {
        removalPolicy: cdk.RemovalPolicy.RETAIN,
      },
      code: lambda.Code.fromAsset(path.resolve('cdk', 'stage-auth-edge'), {
        exclude: ['*.test.*'],
      }),
      description: 'Cognito PKCE + 90-day refresh gate for stage.alliancegenome.org',
    });
    edgeAuthFn.node.addDependency(clientIdParam);

    const stageCertificate = acm.Certificate.fromCertificateArn(
      this,
      'AllianceWildcardCert',
      ALLIANCE_WILDCARD_CERT_ARN
    );

    const gatedBehavior = (
      originDomain: string,
      customHeaders?: Record<string, string>
    ): cloudfront.BehaviorOptions => ({
      origin: new origins.HttpOrigin(originDomain, {
        protocolPolicy: cloudfront.OriginProtocolPolicy.HTTPS_ONLY,
        readTimeout: cdk.Duration.seconds(60),
        customHeaders,
      }),
      viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
      cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
      originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
      edgeLambdas: [
        {
          functionVersion: edgeAuthFn.currentVersion,
          eventType: cloudfront.LambdaEdgeEventType.VIEWER_REQUEST,
        },
      ],
    });

    // CloudFront returns 403 when a request passes through three chained distributions. Amplify is the second,
    // so targets that are also behind CloudFront are reached directly. The matching stage_paths rules above
    // still serve Amplify branch previews.
    const directRoutes: { prefix: string; originDomain: string }[] = JSON.parse(
      fs.readFileSync(path.resolve('cdk', 'stage-auth-edge', 'direct-routes.json'), 'utf8')
    );

    // CloudFront distribution in front of Amplify stage branch so Cognito auth runs at the edge
    // while keeping all Amplify builds and custom rewrite rules intact.
    // Send X-Forwarded-Host explicitly because ALL_VIEWER_EXCEPT_HOST_HEADER replaces Host with the
    // amplifyapp.com origin domain; otherwise Amplify proxies /api/* with X-Forwarded-Host set to the
    // origin-gated amplifyapp.com host (breaking /api/downloads stableURL links with 403).
    const stageDistribution = new cloudfront.Distribution(this, 'StageAuthDistribution', {
      comment: 'stage.alliancegenome.org Cognito-gated CloudFront fronting agr-ui-stage Amplify',
      domainNames: [STAGE_DOMAIN_NAME],
      certificate: stageCertificate,
      defaultBehavior: gatedBehavior(`${stage.branchName}.${amplifyApp.defaultDomain}`, {
        'X-Forwarded-Host': STAGE_DOMAIN_NAME,
      }),
      additionalBehaviors: Object.fromEntries(
        directRoutes.map((route) => [`${route.prefix}*`, gatedBehavior(route.originDomain)])
      ),
    });

    const hostedZone = route53.HostedZone.fromHostedZoneAttributes(this, 'AllianceHostedZone', {
      hostedZoneId: ALLIANCE_HOSTED_ZONE_ID,
      zoneName: 'alliancegenome.org',
    });

    new route53.ARecord(this, 'StageAliasRecord', {
      zone: hostedZone,
      recordName: 'stage',
      target: route53.RecordTarget.fromAlias(new targets.CloudFrontTarget(stageDistribution)),
    });

    new route53.AaaaRecord(this, 'StageAaaaAliasRecord', {
      zone: hostedZone,
      recordName: 'stage',
      target: route53.RecordTarget.fromAlias(new targets.CloudFrontTarget(stageDistribution)),
    });

    // Keep the private VPC/VPN hosted zone in sync so VPN users and VPC test runners resolve stage.
    const privateHostedZone = route53.HostedZone.fromHostedZoneAttributes(this, 'AlliancePrivateHostedZone', {
      hostedZoneId: ALLIANCE_PRIVATE_HOSTED_ZONE_ID,
      zoneName: 'alliancegenome.org',
    });

    new route53.ARecord(this, 'StagePrivateAliasRecord', {
      zone: privateHostedZone,
      recordName: 'stage',
      target: route53.RecordTarget.fromAlias(new targets.CloudFrontTarget(stageDistribution)),
    });

    new route53.AaaaRecord(this, 'StagePrivateAaaaAliasRecord', {
      zone: privateHostedZone,
      recordName: 'stage',
      target: route53.RecordTarget.fromAlias(new targets.CloudFrontTarget(stageDistribution)),
    });

    new cdk.CfnOutput(this, 'StageDistributionDomainName', {
      value: stageDistribution.distributionDomainName,
    });
    new cdk.CfnOutput(this, 'StageEdgeAuthClientId', {
      value: stageAuthClient.userPoolClientId,
    });
  }
}
