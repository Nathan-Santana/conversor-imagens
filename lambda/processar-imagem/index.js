// Parte 3 da atividade: Lambda acionada por upload no S3.
// Lê a imagem enviada, gera uma versão com 300 px de largura em preto e branco
// e salva o resultado no bucket de processadas, com a mesma chave.
const { S3Client, GetObjectCommand, PutObjectCommand } = require('@aws-sdk/client-s3');
const Jimp = require('jimp');

// Dentro do LocalStack, a Lambda roda em outro contêiner: "localhost" não é o LocalStack.
// O LocalStack injeta AWS_ENDPOINT_URL (ou LOCALSTACK_HOSTNAME, em versões antigas).
const endpoint =
  process.env.AWS_ENDPOINT_URL ||
  (process.env.LOCALSTACK_HOSTNAME
    ? `http://${process.env.LOCALSTACK_HOSTNAME}:${process.env.EDGE_PORT || 4566}`
    : undefined);

const s3 = new S3Client({ endpoint, forcePathStyle: true });

const BUCKET_DESTINO = process.env.BUCKET_DESTINO || 'imagens-processadas';
const LARGURA = Number(process.env.LARGURA || 300);

async function lerComoBuffer(stream) {
  const partes = [];
  for await (const parte of stream) partes.push(parte);
  return Buffer.concat(partes);
}

exports.handler = async (event) => {
  // Um evento do S3 pode trazer vários registros
  for (const registro of event.Records || []) {
    const bucketOrigem = registro.s3.bucket.name;
    // O S3 codifica a chave no evento (espaço vira "+")
    const chave = decodeURIComponent(registro.s3.object.key.replace(/\+/g, ' '));
    console.log(`Processando s3://${bucketOrigem}/${chave}`);

    const original = await s3.send(new GetObjectCommand({ Bucket: bucketOrigem, Key: chave }));
    const buffer = await lerComoBuffer(original.Body);

    const imagem = await Jimp.read(buffer);
    const tipo = imagem.getMIME(); // mantém o formato original
    imagem.resize(Math.min(LARGURA, imagem.bitmap.width), Jimp.AUTO).greyscale();
    const resultado = await imagem.getBufferAsync(tipo);

    await s3.send(
      new PutObjectCommand({
        Bucket: BUCKET_DESTINO,
        Key: chave,
        Body: resultado,
        ContentType: tipo,
        Metadata: { origem: `${bucketOrigem}/${chave}` },
      })
    );
    console.log(`Salvo em s3://${BUCKET_DESTINO}/${chave} (${resultado.length} bytes)`);
  }
  return { ok: true };
};
