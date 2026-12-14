ALTER TABLE competencias ADD COLUMN IF NOT EXISTS activa BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE materiales ADD COLUMN IF NOT EXISTS archivo VARCHAR(255);
ALTER TABLE materiales ADD COLUMN IF NOT EXISTS archivo_bytes BYTEA;
ALTER TABLE materiales ADD COLUMN IF NOT EXISTS tipo_archivo VARCHAR(150);

CREATE TABLE IF NOT EXISTS recuperacion_password (
  id TEXT PRIMARY KEY,
  documento VARCHAR(12) NOT NULL REFERENCES usuarios(documento) ON DELETE CASCADE,
  codigo_hash CHAR(64) NOT NULL,
  expira_en TIMESTAMPTZ NOT NULL,
  usado BOOLEAN NOT NULL DEFAULT FALSE,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_recuperacion_documento ON recuperacion_password(documento, expira_en);
