CREATE TABLE IF NOT EXISTS contas (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(id) = 36),
  email TEXT NOT NULL UNIQUE CHECK (length(email) BETWEEN 3 AND 320 AND email = lower(email)),
  nome TEXT NOT NULL CHECK (length(nome) BETWEEN 1 AND 512),
  senha TEXT CHECK (senha IS NULL OR length(senha) BETWEEN 40 AND 200),
  google_sub TEXT UNIQUE CHECK (google_sub IS NULL OR length(google_sub) BETWEEN 1 AND 255),
  email_confirmado INTEGER NOT NULL DEFAULT 0 CHECK (email_confirmado IN (0, 1)),
  geracao INTEGER NOT NULL DEFAULT 0 CHECK (geracao >= 0),
  falhas INTEGER NOT NULL DEFAULT 0 CHECK (falhas BETWEEN 0 AND 5),
  bloqueio_ate INTEGER CHECK (bloqueio_ate IS NULL OR bloqueio_ate > 0),
  redefinicao TEXT UNIQUE CHECK (redefinicao IS NULL OR length(redefinicao) = 43),
  redefinicao_expira INTEGER CHECK ((redefinicao IS NULL) = (redefinicao_expira IS NULL)),
  redefinicao_enviada_em INTEGER,
  primeiro_acesso_em TEXT NOT NULL,
  ultimo_acesso_em TEXT NOT NULL,
  CHECK (senha IS NOT NULL OR google_sub IS NOT NULL)
) STRICT;

-- Cadastros do Google provaram o e-mail. Se dois cadastros tiverem o mesmo e-mail, fica o de uso mais recente.
INSERT INTO contas (id, email, nome, google_sub, email_confirmado, primeiro_acesso_em, ultimo_acesso_em)
SELECT
  lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' ||
    substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6))),
  lower(trim(email_verificado)), nome, google_sub, 1, primeiro_acesso_em, ultimo_acesso_em
FROM usuarios WHERE true ORDER BY ultimo_acesso_em DESC
ON CONFLICT DO NOTHING;

DROP TABLE usuarios;
