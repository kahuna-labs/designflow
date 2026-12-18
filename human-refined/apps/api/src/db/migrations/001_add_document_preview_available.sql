ALTER TABLE documents
ADD COLUMN preview_available INTEGER NOT NULL DEFAULT 0
CHECK (preview_available IN (0, 1));
