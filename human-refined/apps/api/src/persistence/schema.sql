PRAGMA foreign_keys = ON;

CREATE TABLE accounts (
    account_id          TEXT PRIMARY KEY,
    email               TEXT NOT NULL,
    normalized_email    TEXT NOT NULL UNIQUE,
    password_scheme     TEXT NOT NULL CHECK (password_scheme = 'argon2id'),
    password_salt       BLOB NOT NULL CHECK (length(password_salt) >= 16),
    password_digest     BLOB NOT NULL,
    password_memory_kib INTEGER NOT NULL CHECK (password_memory_kib >= 19456),
    password_passes     INTEGER NOT NULL CHECK (password_passes >= 2)
);

CREATE TABLE account_sessions (
    session_id     TEXT PRIMARY KEY,
    account_id     TEXT NOT NULL REFERENCES accounts(account_id),
    token_verifier BLOB NOT NULL UNIQUE,
    state          TEXT NOT NULL CHECK (state IN ('active', 'revoked'))
);

CREATE TABLE document_revisions (
    revision_id     TEXT PRIMARY KEY,
    document_id     TEXT NOT NULL REFERENCES documents(document_id) ON DELETE CASCADE,
    revision_number INTEGER NOT NULL CHECK (revision_number > 0),
    design_json     TEXT NOT NULL CHECK (json_valid(design_json)),
    created_at      TEXT NOT NULL,
    UNIQUE (document_id, revision_number),
    UNIQUE (document_id, revision_id)
);

CREATE TABLE documents (
    document_id         TEXT PRIMARY KEY,
    owner_account_id    TEXT NOT NULL REFERENCES accounts(account_id),
    name                TEXT NOT NULL,
    current_revision_id TEXT NOT NULL,
    preview_available   INTEGER NOT NULL DEFAULT 0 CHECK (preview_available IN (0, 1)),
    created_at          TEXT NOT NULL,
    modified_at         TEXT NOT NULL,
    FOREIGN KEY (document_id, current_revision_id)
        REFERENCES document_revisions(document_id, revision_id)
        DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE image_sources (
    source_id        TEXT PRIMARY KEY,
    owner_account_id TEXT NOT NULL REFERENCES accounts(account_id),
    filename         TEXT NOT NULL,
    media_type       TEXT NOT NULL CHECK (media_type IN ('image/png', 'image/jpeg')),
    byte_size        INTEGER NOT NULL CHECK (byte_size BETWEEN 1 AND 20971520),
    width            INTEGER NOT NULL CHECK (width BETWEEN 1 AND 4096),
    height           INTEGER NOT NULL CHECK (height BETWEEN 1 AND 4096),
    sha256           TEXT NOT NULL
);

CREATE TABLE document_image_sources (
    document_id TEXT NOT NULL REFERENCES documents(document_id) ON DELETE CASCADE,
    source_id   TEXT NOT NULL REFERENCES image_sources(source_id),
    PRIMARY KEY (document_id, source_id)
);

CREATE TABLE revision_image_sources (
    revision_id TEXT NOT NULL REFERENCES document_revisions(revision_id) ON DELETE CASCADE,
    source_id   TEXT NOT NULL REFERENCES image_sources(source_id),
    PRIMARY KEY (revision_id, source_id)
);

CREATE TABLE personal_templates (
    template_id      TEXT PRIMARY KEY,
    owner_account_id TEXT NOT NULL REFERENCES accounts(account_id),
    name             TEXT NOT NULL,
    design_json      TEXT NOT NULL CHECK (json_valid(design_json)),
    created_at       TEXT NOT NULL,
    modified_at      TEXT NOT NULL
);

CREATE TABLE template_image_sources (
    template_id TEXT NOT NULL REFERENCES personal_templates(template_id) ON DELETE CASCADE,
    source_id   TEXT NOT NULL REFERENCES image_sources(source_id),
    PRIMARY KEY (template_id, source_id)
);

CREATE INDEX documents_owner_account_id
    ON documents(owner_account_id);

CREATE INDEX image_sources_owner_account_id
    ON image_sources(owner_account_id);

CREATE INDEX document_image_sources_source_id
    ON document_image_sources(source_id);

CREATE INDEX revision_image_sources_source_id
    ON revision_image_sources(source_id);

CREATE INDEX personal_templates_owner_account_id
    ON personal_templates(owner_account_id);

CREATE INDEX template_image_sources_source_id
    ON template_image_sources(source_id);

CREATE TRIGGER document_revisions_immutable
BEFORE UPDATE ON document_revisions
BEGIN
    SELECT RAISE(ABORT, 'saved revisions are immutable');
END;

CREATE TRIGGER personal_template_composition_immutable
BEFORE UPDATE OF template_id, owner_account_id, design_json, created_at
ON personal_templates
BEGIN
    SELECT RAISE(ABORT, 'template composition is immutable');
END;

CREATE TRIGGER image_source_metadata_immutable
BEFORE UPDATE ON image_sources
BEGIN
    SELECT RAISE(ABORT, 'image-source metadata is immutable');
END;
