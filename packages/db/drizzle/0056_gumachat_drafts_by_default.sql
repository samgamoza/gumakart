-- GumaChat starts in drafts mode (decided 16 December 2026).
--
-- A newly connected Facebook Page, Instagram account or WhatsApp number now starts with
-- auto-replies off: GumaChat drafts, the seller sends. The seller turns auto-replies on per
-- channel in Channels. Pages that are already connected keep the setting they have: this only
-- changes the default for new rows, and no existing row is touched.

ALTER TABLE "social_accounts" ALTER COLUMN "ai_closer_mode" SET DEFAULT 'off';
