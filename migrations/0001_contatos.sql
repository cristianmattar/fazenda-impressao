-- Contatos recebidos pelos formulários do site. É a fonte da verdade: o e-mail ao Israel é só o aviso.
-- Datas em ISO 8601 UTC (texto), para ordenar e comparar direto no SQL.
CREATE TABLE contatos (
  id               TEXT PRIMARY KEY,                       -- UUID; também é a chave de idempotência no Resend
  criado_em        TEXT NOT NULL,
  perfil           TEXT NOT NULL CHECK (perfil IN ('marca', 'fazenda', 'designer')),
  nome             TEXT NOT NULL,
  email            TEXT NOT NULL,                          -- sempre em minúsculas, para busca por titular (LGPD)
  whatsapp         TEXT,
  dados            TEXT NOT NULL CHECK (json_valid(dados)), -- todos os campos do formulário do perfil
  -- Prova do consentimento (LGPD, art. 8º, § 2º).
  consentimento_ip TEXT,
  versao_politica  TEXT NOT NULL,
  -- Envio do aviso por e-mail. Os que não saíram são reenviados pelo cron do Worker.
  email_status     TEXT NOT NULL DEFAULT 'pendente' CHECK (email_status IN ('pendente', 'enviado', 'falhou')),
  email_tentativas INTEGER NOT NULL DEFAULT 0,
  email_id         TEXT,                                   -- id da mensagem no Resend
  email_erro       TEXT
);

CREATE INDEX contatos_email ON contatos (email);
CREATE INDEX contatos_criado_em ON contatos (criado_em);
CREATE INDEX contatos_email_pendente ON contatos (email_status, criado_em) WHERE email_status <> 'enviado';
