ALTER TABLE sesiones_auth
  ADD COLUMN IF NOT EXISTS ultima_actividad TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_sesiones_ultima_actividad ON sesiones_auth(ultima_actividad);

INSERT INTO portal_public_sites (id, name, city, address, is_active)
SELECT id, nombre, ciudad, direccion, activa
FROM sedes
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  city = EXCLUDED.city,
  address = EXCLUDED.address,
  is_active = EXCLUDED.is_active;

INSERT INTO portal_public_programs (id, name, code, site_id, is_public)
SELECT id, nombre, codigo, sede_id, TRUE
FROM programas
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  code = EXCLUDED.code,
  site_id = EXCLUDED.site_id,
  is_public = TRUE;

CREATE OR REPLACE FUNCTION sync_public_site() RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM portal_public_sites WHERE id = OLD.id;
    RETURN OLD;
  END IF;
  INSERT INTO portal_public_sites (id, name, city, address, is_active)
  VALUES (NEW.id, NEW.nombre, NEW.ciudad, NEW.direccion, NEW.activa)
  ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    city = EXCLUDED.city,
    address = EXCLUDED.address,
    is_active = EXCLUDED.is_active;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sync_public_site ON sedes;
CREATE TRIGGER trg_sync_public_site
AFTER INSERT OR UPDATE OR DELETE ON sedes
FOR EACH ROW EXECUTE FUNCTION sync_public_site();

CREATE OR REPLACE FUNCTION sync_public_program() RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM portal_public_programs WHERE id = OLD.id;
    RETURN OLD;
  END IF;
  INSERT INTO portal_public_programs (id, name, code, site_id, is_public)
  VALUES (NEW.id, NEW.nombre, NEW.codigo, NEW.sede_id, TRUE)
  ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name,
    code = EXCLUDED.code,
    site_id = EXCLUDED.site_id,
    is_public = TRUE;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sync_public_program ON programas;
CREATE TRIGGER trg_sync_public_program
AFTER INSERT OR UPDATE OR DELETE ON programas
FOR EACH ROW EXECUTE FUNCTION sync_public_program();
