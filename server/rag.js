const { getPool } = require("./db");

const MAX_CHARS = 1200;
const OVERLAP = 180;
const EMBEDDING_DIMENSIONS = 1536;
const MAX_CONTEXT_CHUNKS = 6;

function splitText(text) {
  const normalized = String(text || "")
    .replace(/\r/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 1_000_000);
  const chunks = [];
  for (let start = 0; start < normalized.length; start += MAX_CHARS - OVERLAP) {
    const part = normalized.slice(start, start + MAX_CHARS).trim();
    if (part) chunks.push(part);
  }
  return chunks;
}

function apiConfiguration() {
  const key = process.env.AI_API_KEY;
  if (!key) {
    const error = new Error("El asistente RAG no está configurado: falta AI_API_KEY en las variables del servidor.");
    error.status = 503;
    throw error;
  }
  const base = (process.env.AI_API_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  return { base, key };
}

async function aiRequest(endpoint, body) {
  const { base, key } = apiConfiguration();
  let response;
  try {
    response = await fetch(`${base}${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60000),
    });
  } catch (error) {
    const wrapped = new Error(error.name === "TimeoutError"
      ? "El proveedor de IA tardó demasiado en responder. Inténtalo de nuevo."
      : "No fue posible conectar con el proveedor de IA. Verifica AI_API_BASE_URL y la conexión del servidor.");
    wrapped.status = 502;
    throw wrapped;
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = payload.error?.message || payload.message;
    const error = new Error(message
      ? `El proveedor de IA rechazó la solicitud: ${String(message).slice(0, 500)}`
      : `El proveedor de IA respondió HTTP ${response.status}.`);
    error.status = response.status === 401 || response.status === 403 ? 503 : 502;
    throw error;
  }
  return payload;
}

async function embed(texts) {
  if (!Array.isArray(texts) || texts.length === 0) return [];
  const result = await aiRequest("/embeddings", {
    model: process.env.AI_EMBEDDING_MODEL || "text-embedding-3-small",
    input: texts,
    dimensions: EMBEDDING_DIMENSIONS,
  });
  if (!Array.isArray(result.data) || result.data.length !== texts.length) {
    throw new Error("El proveedor de embeddings devolvió una respuesta incompleta.");
  }
  const ordered = [...result.data].sort((a, b) => a.index - b.index);
  return ordered.map((item) => {
    const vector = item.embedding;
    if (!Array.isArray(vector) || vector.length !== EMBEDDING_DIMENSIONS || vector.some((value) => !Number.isFinite(value))) {
      throw new Error(`El modelo de embeddings debe devolver exactamente ${EMBEDDING_DIMENSIONS} valores por texto. Revisa AI_EMBEDDING_MODEL.`);
    }
    return vector;
  });
}

async function extractDocument(buffer, mime, filename) {
  const ext = filename.toLowerCase().split(".").pop();
  if (mime === "text/plain" || ext === "txt" || ext === "md") return buffer.toString("utf8");
  if (mime === "application/pdf" || ext === "pdf") {
    const pdf = require("pdf-parse");
    const parsed = await pdf(buffer);
    return parsed.text;
  }
  if (mime.includes("word") || ext === "docx") {
    const mammoth = require("mammoth");
    const parsed = await mammoth.extractRawText({ buffer });
    return parsed.value;
  }
  throw new Error("Formato no compatible para indexación. Usa PDF, DOCX o TXT.");
}

async function indexMaterial(client, materialId, text) {
  const chunks = splitText(text);
  if (!chunks.length) return 0;
  let index = 0;
  for (let offset = 0; offset < chunks.length; offset += 32) {
    const batch = chunks.slice(offset, offset + 32);
    const vectors = await embed(batch);
    for (let i = 0; i < batch.length; i += 1) {
      await client.query(
        `INSERT INTO material_chunks (material_id, chunk_index, content, embedding)
         VALUES ($1, $2, $3, $4::vector)`,
        [materialId, index++, batch[i], `[${vectors[i].join(",")}]`],
      );
    }
  }
  return chunks.length;
}

function accessClause(user, alias = "m") {
  if (user.role === "administrador" || user.role === "coordinador") return { sql: "TRUE", params: [] };
  if (user.role === "instructor") return {
    sql: `(${alias}.propietario_id = $1 OR ${alias}.visibilidad = 'Público' OR
      (${alias}.visibilidad = 'Privado (solo mi ficha)' AND EXISTS (
        SELECT 1 FROM material_fichas mf JOIN fichas f ON f.id = mf.ficha_id
        WHERE mf.material_id = ${alias}.id AND (f.instructor_jefe_id = $1 OR EXISTS (
          SELECT 1 FROM competencias c WHERE c.programa_id = f.programa_id AND c.instructor_id = $1
        ))
      )))`,
    params: [user.referencia_id],
  };
  return {
    sql: `(${alias}.visibilidad = 'Público' OR (${alias}.visibilidad = 'Privado (solo mi ficha)' AND EXISTS (
      SELECT 1 FROM material_fichas mf JOIN fichas f ON f.id = mf.ficha_id
      JOIN aprendices a ON a.ficha_id = f.id
      WHERE mf.material_id = ${alias}.id AND a.documento = $1
    )))`,
    params: [user.documento],
  };
}

async function answerQuestion(user, question) {
  const cleanQuestion = String(question || "").trim();
  if (!cleanQuestion || cleanQuestion.length > 2000) {
    const error = new Error("Escribe una pregunta de hasta 2.000 caracteres.");
    error.status = 400;
    throw error;
  }
  const scope = accessClause(user);
  const queryVector = (await embed([cleanQuestion]))[0];
  const vectorPosition = scope.params.length + 1;
  const result = await getPool().query(
    `SELECT mc.content, m.titulo, c.nombre AS competencia,
            1 - (mc.embedding <=> $${vectorPosition}::vector) AS similarity
     FROM material_chunks mc JOIN materiales m ON m.id = mc.material_id
     JOIN competencias c ON c.id = m.competencia_id
     WHERE ${scope.sql}
     ORDER BY mc.embedding <=> $${vectorPosition}::vector
     LIMIT ${MAX_CONTEXT_CHUNKS}`,
    [...scope.params, `[${queryVector.join(",")}]`],
  );
  const context = result.rows.filter((row) => Number(row.similarity) >= 0.15);
  if (!context.length) return {
    answer: "No encontré fragmentos suficientemente relacionados en los materiales a los que tienes acceso. Prueba con otros términos o solicita a tu instructor que publique e indexe el documento.",
    sources: [],
  };

  const contextText = context.map((row, i) =>
    `[${i + 1}] Documento: ${row.titulo} | Competencia: ${row.competencia}\n${row.content}`,
  ).join("\n\n");
  const completion = await aiRequest("/chat/completions", {
    model: process.env.AI_CHAT_MODEL || "gpt-4o-mini",
    temperature: 0.1,
    messages: [
      { role: "system", content: "Eres el asistente académico del Portafolio Digital SENA. Responde en español y utiliza exclusivamente la información del CONTEXTO documental. No inventes datos, normas, políticas, fechas ni procedimientos. Si el contexto no permite responder, dilo explícitamente y recomienda consultar al instructor. Incluye referencias [1], [2], etc. junto a las afirmaciones respaldadas y usa solo fuentes existentes. Distingue información explícita de inferencias." },
      { role: "user", content: `CONTEXTO DOCUMENTAL:\n${contextText}\n\nPREGUNTA:\n${cleanQuestion}` },
    ],
  });
  const answer = completion.choices?.[0]?.message?.content;
  if (typeof answer !== "string" || !answer.trim()) throw new Error("El proveedor de IA no devolvió una respuesta de texto.");
  return {
    answer: answer.trim(),
    sources: context.map((row) => ({ title: row.titulo, competency: row.competencia, similarity: Number(row.similarity) })),
  };
}

module.exports = { extractDocument, indexMaterial, answerQuestion, accessClause, splitText };
