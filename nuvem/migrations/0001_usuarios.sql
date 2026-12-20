CREATE TABLE IF NOT EXISTS usuarios (
  google_sub TEXT PRIMARY KEY NOT NULL CHECK (length(google_sub) BETWEEN 1 AND 255),
  nome TEXT NOT NULL CHECK (length(nome) BETWEEN 1 AND 512),
  email_verificado TEXT NOT NULL CHECK (length(email_verificado) BETWEEN 3 AND 320),
  primeiro_acesso_em TEXT NOT NULL,
  ultimo_acesso_em TEXT NOT NULL
) STRICT;
