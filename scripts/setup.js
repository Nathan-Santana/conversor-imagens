// Cria tudo o que o app precisa no LocalStack:
// 2 buckets S3, a tabela de usuários no DynamoDB, a Lambda e o gatilho S3 -> Lambda.
// Pode ser executado de novo sem problema (recria o que precisar).
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const AdmZip = require('adm-zip');
const {
  CreateBucketCommand,
  PutBucketNotificationConfigurationCommand,
} = require('@aws-sdk/client-s3');
const {
  CreateTableCommand,
  waitUntilTableExists,
} = require('@aws-sdk/client-dynamodb');
const {
  CreateFunctionCommand,
  DeleteFunctionCommand,
  AddPermissionCommand,
  waitUntilFunctionActiveV2,
} = require('@aws-sdk/client-lambda');
const { s3, dynamoBase, lambda } = require('../src/aws');
const config = require('../src/config');

const PASTA_LAMBDA = path.join(__dirname, '..', 'lambda', 'processar-imagem');
const RUNTIME = process.env.LAMBDA_RUNTIME || 'nodejs22.x';

function passo(texto) {
  console.log(`\n> ${texto}`);
}

async function verificarLocalStack() {
  passo(`Verificando o LocalStack em ${config.endpoint}`);
  // Tenta por até 2 minutos, porque o LocalStack pode ainda estar iniciando
  for (let tentativa = 1; tentativa <= 60; tentativa++) {
    try {
      const resposta = await fetch(`${config.endpoint}/_localstack/health`);
      const saude = await resposta.json();
      console.log('  Serviços:', JSON.stringify(saude.services));
      return;
    } catch {
      if (tentativa % 5 === 0) console.log('  Ainda esperando o LocalStack...');
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  throw new Error(
    'LocalStack não respondeu. Confira o LOCALSTACK_AUTH_TOKEN no .env e rode "docker logs localstack".'
  );
}

async function criarBucket(nome) {
  try {
    await s3.send(new CreateBucketCommand({ Bucket: nome }));
    console.log(`  Bucket criado: ${nome}`);
  } catch (e) {
    if (e.name === 'BucketAlreadyOwnedByYou' || e.name === 'BucketAlreadyExists') {
      console.log(`  Bucket já existia: ${nome}`);
    } else {
      throw e;
    }
  }
}

async function criarTabela() {
  try {
    await dynamoBase.send(
      new CreateTableCommand({
        TableName: config.tabelaUsuarios,
        AttributeDefinitions: [{ AttributeName: 'email', AttributeType: 'S' }],
        KeySchema: [{ AttributeName: 'email', KeyType: 'HASH' }],
        BillingMode: 'PAY_PER_REQUEST',
      })
    );
    await waitUntilTableExists(
      { client: dynamoBase, maxWaitTime: 30 },
      { TableName: config.tabelaUsuarios }
    );
    console.log(`  Tabela criada: ${config.tabelaUsuarios} (chave: email)`);
  } catch (e) {
    if (e.name === 'ResourceInUseException') {
      console.log(`  Tabela já existia: ${config.tabelaUsuarios}`);
    } else {
      throw e;
    }
  }
}

function empacotarLambda() {
  passo('Empacotando a Lambda em .zip');
  // No Docker as dependências já vêm instaladas pelo Dockerfile
  if (!fs.existsSync(path.join(PASTA_LAMBDA, 'node_modules'))) {
    execSync('npm install --omit=dev --no-audit --no-fund', {
      cwd: PASTA_LAMBDA,
      stdio: 'inherit',
    });
  }
  const zip = new AdmZip();
  zip.addLocalFolder(PASTA_LAMBDA);
  const buffer = zip.toBuffer();
  console.log(`  Pacote: ${(buffer.length / 1024 / 1024).toFixed(1)} MB`);
  return buffer;
}

async function criarLambda(pacote) {
  passo(`Criando a função Lambda "${config.nomeLambda}" (${RUNTIME})`);

  // Se já existir, apaga para recriar com o código novo
  try {
    await lambda.send(new DeleteFunctionCommand({ FunctionName: config.nomeLambda }));
    console.log('  Versão anterior removida');
  } catch (e) {
    if (e.name !== 'ResourceNotFoundException') throw e;
  }

  const criada = await lambda.send(
    new CreateFunctionCommand({
      FunctionName: config.nomeLambda,
      Runtime: RUNTIME,
      Handler: 'index.handler',
      // O LocalStack não valida IAM por padrão, então a role pode ser fictícia
      Role: 'arn:aws:iam::000000000000:role/lambda-role',
      Code: { ZipFile: pacote },
      Timeout: 30,
      MemorySize: 512,
      Environment: { Variables: { BUCKET_DESTINO: config.bucketProcessadas } },
    })
  );

  console.log('  Aguardando a função ficar ativa...');
  await waitUntilFunctionActiveV2(
    { client: lambda, maxWaitTime: 120 },
    { FunctionName: config.nomeLambda }
  );
  console.log(`  Função ativa: ${criada.FunctionArn}`);
  return criada.FunctionArn;
}

async function ligarGatilho(arnLambda) {
  passo(`Ligando o gatilho: upload em ${config.bucketOriginais} -> ${config.nomeLambda}`);

  // Na AWS real esta permissão é obrigatória; no LocalStack não atrapalha
  try {
    await lambda.send(
      new AddPermissionCommand({
        FunctionName: config.nomeLambda,
        StatementId: 's3-invoke',
        Action: 'lambda:InvokeFunction',
        Principal: 's3.amazonaws.com',
        SourceArn: `arn:aws:s3:::${config.bucketOriginais}`,
      })
    );
  } catch (e) {
    if (e.name !== 'ResourceConflictException') throw e;
  }

  // O gatilho fica SÓ no bucket de originais. Se ficasse no de processadas,
  // cada resultado da Lambda dispararia a Lambda de novo (loop infinito).
  await s3.send(
    new PutBucketNotificationConfigurationCommand({
      Bucket: config.bucketOriginais,
      NotificationConfiguration: {
        LambdaFunctionConfigurations: [
          { LambdaFunctionArn: arnLambda, Events: ['s3:ObjectCreated:*'] },
        ],
      },
    })
  );
  console.log('  Gatilho configurado');
}

async function main() {
  await verificarLocalStack();

  passo('Criando os buckets S3');
  await criarBucket(config.bucketOriginais);
  await criarBucket(config.bucketProcessadas);

  passo('Criando a tabela no DynamoDB');
  await criarTabela();

  const pacote = empacotarLambda();
  const arn = await criarLambda(pacote);
  await ligarGatilho(arn);

  console.log('\nSetup concluído no LocalStack.');
}

main().catch((erro) => {
  console.error('\nFalha no setup:', erro.message);
  process.exit(1);
});
