// Clientes da AWS apontando para o LocalStack.
const { S3Client } = require('@aws-sdk/client-s3');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient } = require('@aws-sdk/lib-dynamodb');
const { LambdaClient } = require('@aws-sdk/client-lambda');
const config = require('./config');

const base = {
  endpoint: config.endpoint,
  region: config.regiao,
  credentials: config.credenciais,
};

// forcePathStyle: usa http://localhost:4566/bucket/chave em vez de http://bucket.localhost:4566/chave
const s3 = new S3Client({ ...base, forcePathStyle: true });

// Cliente "cru" do DynamoDB (usado no setup para criar a tabela)
const dynamoBase = new DynamoDBClient(base);

// O DocumentClient converte objetos JavaScript para o formato do DynamoDB automaticamente
const dynamo = DynamoDBDocumentClient.from(dynamoBase);

const lambda = new LambdaClient(base);

module.exports = { s3, dynamo, dynamoBase, lambda };
