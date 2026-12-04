-- Email copies of a picture (2026-12-04, email redesign): mail programs cannot all show WebP (classic Outlook, some
-- webmail), so the media worker also writes two JPEGs per raster picture - `email-thumb.jpg` (160 x 160, the whole
-- picture on white, for order lines) and `email-wide.jpg` (up to 1072 px wide, for a message's picture). `email_copy`
-- says both exist; an email names one only when it is true (`emailPictureUrl` in @effy/shared-types). Written only by the
-- media worker, the table's one writer. Pictures made before this read false until `renderEmailCopies` re-renders them.

-- +goose Up
ALTER TABLE public.media_rendition ADD COLUMN email_copy boolean NOT NULL DEFAULT false;
ALTER TABLE public.media_rendition ADD CONSTRAINT media_rendition_email_copy_ck CHECK (status = 'ready' OR NOT email_copy);

-- +goose Down
ALTER TABLE public.media_rendition DROP COLUMN email_copy;
