-- Retire only the two helpers introduced for the former contract filter.
drop function if exists public.identification_attachment_presence(text, text, text[]);
drop function if exists attachment_private.identification_presence(text, text, text[]);
