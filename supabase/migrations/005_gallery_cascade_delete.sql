BEGIN;

ALTER TABLE public.gallery_photos
DROP CONSTRAINT gallery_photos_album_id_fkey;

ALTER TABLE public.gallery_photos
ADD CONSTRAINT gallery_photos_album_id_fkey
FOREIGN KEY (album_id)
REFERENCES public.gallery_albums(id)
ON DELETE CASCADE;

COMMIT;