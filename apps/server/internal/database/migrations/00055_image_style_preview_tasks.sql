-- +goose Up
-- A system preview is an auditable generation task, but never a personal creation.
CREATE TABLE image_style_preview_tasks (
  task_id uuid PRIMARY KEY REFERENCES image_tasks(id),
  style_id text NOT NULL CHECK (length(style_id) BETWEEN 1 AND 80),
  style_revision text NOT NULL CHECK (length(style_revision) BETWEEN 1 AND 150),
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Repair only the exact first-batch task/asset pairs recorded in image-style-previews.json.
-- Similar prompts, styled user tasks, receipts, frozen inputs and charges remain untouched.
INSERT INTO image_style_preview_tasks(task_id, style_id, style_revision)
SELECT t.id, seed.style_id, seed.style_revision
FROM (VALUES
  ('7c9196b1-f292-4375-b0a0-09aa71d97254'::uuid, '7c9196b1-f292-4375-b0a0-09aa71d97254'::uuid, 'natural-photo', '8b3746d95fe8786f4c0b72895edf801da874dafda8c581ea230c66356bf12e00'),
  ('985a2208-a19d-4ce7-9c7d-98c18046f389'::uuid, '985a2208-a19d-4ce7-9c7d-98c18046f389'::uuid, 'cinematic', 'cc9c84a534b2821cd7314b46cd6360510dde5ea47f550f48f56137ed6d57f50f'),
  ('2b2b71ca-5e3b-43ce-a713-21cb07a6c430'::uuid, '2b2b71ca-5e3b-43ce-a713-21cb07a6c430'::uuid, 'film-grain', 'bad430850dea5b43aec4bf24736af16b5061ab80ed9d27bde0cce11edc558806'),
  ('f51f7af9-586f-4a75-bef6-876c0538a8e9'::uuid, 'f51f7af9-586f-4a75-bef6-876c0538a8e9'::uuid, 'monochrome', 'a59c49eb552b6ce7e2c268e5b8084f6f1b924fe3952a2a08fabb72dc49ea37ca'),
  ('e4cccb81-6a9c-4ccc-8790-9b05f697ec54'::uuid, 'e4cccb81-6a9c-4ccc-8790-9b05f697ec54'::uuid, 'studio-product', '8c9492f0516769971735081b2c87c72701cd5e7cc98767bbbfa5dc5d2c04c7d8'),
  ('9ce70201-306c-48cb-92a2-01ffdc029ff8'::uuid, '9ce70201-306c-48cb-92a2-01ffdc029ff8'::uuid, 'vintage-pictorial', '622e8fefca7d5abdf9fa624353b8a93c22a4b0ca665f143cca4ed9a05339fe45'),
  ('1f588583-74df-4c23-9500-5f3f869764c6'::uuid, '1f588583-74df-4c23-9500-5f3f869764c6'::uuid, 'watercolor', '4349addee3726b3d1463ca475c56283e86bd88a4034e7e8f52ff9cb3d8f05d15'),
  ('2df7c5ce-902c-4834-bd32-00cabe6761d1'::uuid, '2df7c5ce-902c-4834-bd32-00cabe6761d1'::uuid, 'flat-vector', 'e4cb99fc00e91eeed91da34dedab50b159c7e2983716e16e828b66eb9f2ba5f1'),
  ('0eb472a7-e8ab-4672-91ad-bd312028a942'::uuid, '0eb472a7-e8ab-4672-91ad-bd312028a942'::uuid, 'colored-pencil', 'd9bd37df7a9abfc37040f72a73ba6a1a10e2723a2ff6fa5617353d284a61dd91'),
  ('b83621e8-3b35-4981-837d-eeb6e4f019e6'::uuid, 'b83621e8-3b35-4981-837d-eeb6e4f019e6'::uuid, 'line-art', '83bf81e00dbe4c97f2d9436c39abf555067954e4e037a7f4c51f79c7f92a608e'),
  ('79a70785-1529-46d4-afa7-05db23863e6d'::uuid, '79a70785-1529-46d4-afa7-05db23863e6d'::uuid, 'storybook', '6d4ee70521d4e8d924a6c7f7225ed4453680349951315bccd34e6640de4fb10f'),
  ('6d4b104c-1aff-492f-ad78-500ff3dabf25'::uuid, '6d4b104c-1aff-492f-ad78-500ff3dabf25'::uuid, 'retro-comic', '5dd95de0dda82b80c62595eb208650bdecd9966820ecf8ee17876aa92aee572f'),
  ('eafd5b79-880e-49db-95e7-2da73765d484'::uuid, 'eafd5b79-880e-49db-95e7-2da73765d484'::uuid, 'pixel-art', '3b630aab73311cf2b35508381ae9cafed462a909398ac8d1cdffd1f4fb15de9e'),
  ('54b15a57-27ce-47c8-86b9-5e6b8d5c86be'::uuid, '54b15a57-27ce-47c8-86b9-5e6b8d5c86be'::uuid, 'chromolithograph', 'ee84629435f1add4c31b2bb42c038d5d232b664056cb3dd6da3bb8f3e4ad5364'),
  ('d3dcc15d-3ff1-4229-b608-5639cc0033b7'::uuid, 'd3dcc15d-3ff1-4229-b608-5639cc0033b7'::uuid, 'oil', '402114a70f89c5342c274f1fa6c8f524418e263fe79565bbc2d11103544d93f9'),
  ('b057d13d-161c-4fb9-a5df-658cfd88f5cd'::uuid, 'b057d13d-161c-4fb9-a5df-658cfd88f5cd'::uuid, 'gouache', 'a081d88f621a6808a47a74d6d34ee41022cad2325a0ea58607df3d22e8f8209f'),
  ('b8747d33-94bc-4ced-af5e-773fe46b0263'::uuid, 'b8747d33-94bc-4ced-af5e-773fe46b0263'::uuid, 'ink-wash', 'e446ee414febb649da5ae346035a1a569ed0115fb8b4411c978510d56085b3cd'),
  ('7afe64da-e45d-49bb-902c-749900d69e90'::uuid, '7afe64da-e45d-49bb-902c-749900d69e90'::uuid, 'ukiyo-e', 'ba85ecb6d40da11dc4ac4585e3157bdbb693b45788c27e1dc3a72d74e0f17ab4'),
  ('ebaef0f5-16a0-4afa-b4f5-c26321ae6991'::uuid, 'ebaef0f5-16a0-4afa-b4f5-c26321ae6991'::uuid, 'cyanotype', 'd424abfeb5c3fb2f5a6216c40689ee963c1e0f7f526fa0a8ac785ae8ab65bb3b'),
  ('95d1a12c-06ed-4b91-8dbb-83f15a1a1285'::uuid, '95d1a12c-06ed-4b91-8dbb-83f15a1a1285'::uuid, 'alcohol-ink', '6c3a18eb4fd46f38b9dbb84553b9811b2172f6487d37f88f49f8a1d8198aa68b'),
  ('f73ca618-42b5-4446-a3e3-fe77bb627983'::uuid, 'f73ca618-42b5-4446-a3e3-fe77bb627983'::uuid, 'clay', '754eb8d404d80ec39775c2fc08ff045f67d964d969b92ccfaa439f8175e8ef22'),
  ('917c8768-a5af-4770-8789-f42383b9ec61'::uuid, '917c8768-a5af-4770-8789-f42383b9ec61'::uuid, 'felt', '8282e0f3982c5976b4bd5560307ee54ac9565a7c7b6979e5229448a0cce7859f'),
  ('ce334e70-4a7c-4f38-8691-6b5d24d56fc3'::uuid, 'ce334e70-4a7c-4f38-8691-6b5d24d56fc3'::uuid, 'paper', '412db543444097d03cb0b8407ee0fef813b553b942de95d5ab4288bed6d41d10'),
  ('6c072538-b4ea-4466-b051-aa4bb9af2008'::uuid, '6c072538-b4ea-4466-b051-aa4bb9af2008'::uuid, 'isometric', '41615ce8818b1e228ce1abc8af12638eca7c01a30984b8d28482e9b3e47d9dc9'),
  ('7814c978-749f-4323-85b7-f09d299a8cdc'::uuid, '7814c978-749f-4323-85b7-f09d299a8cdc'::uuid, 'frosted-glass', '7bee0546281648e0aff0484c0b45d2944bd28f5f7e83ceeaee533783cca61490'),
  ('3f183bc9-de17-4e1e-818c-4ef3fb6d8c93'::uuid, '3f183bc9-de17-4e1e-818c-4ef3fb6d8c93'::uuid, 'carved-stone', '95c34587bc4ada1b01892f4a6c90e5af7ba2e28c551de035f39350168a889165'),
  ('c5997967-4b64-4d11-8318-3cb4ce766a83'::uuid, 'c5997967-4b64-4d11-8318-3cb4ce766a83'::uuid, 'bauhaus', 'd8685524dec97987dd74f96b346710d565f510d4f1740f71811f2c09932eef61'),
  ('fd3fd72a-c19f-4708-832f-7a79513c30bd'::uuid, 'fd3fd72a-c19f-4708-832f-7a79513c30bd'::uuid, 'punk-collage', '684ac35c6839dfb9d3540ef560356dc105977a7f9dc6c7cd81e15e550c2f767a'),
  ('7ebb8fbf-68be-4cb6-95cc-a8732435f428'::uuid, '7ebb8fbf-68be-4cb6-95cc-a8732435f428'::uuid, 'vintage-travel', 'e6797524849b5f9631aa15df6011180fab1fd8548f2fcbc6b0f6e01dd3a57d37'),
  ('8885c53a-7b3e-4895-a50f-52121ade91e4'::uuid, '8885c53a-7b3e-4895-a50f-52121ade91e4'::uuid, 'halftone', 'd045273982c6a21901fa91e3c9d6732a4696e1ad0426030479285799187b01c6'),
  ('5edf213a-c6e3-47ae-bdea-d2594ba0bbe5'::uuid, '5edf213a-c6e3-47ae-bdea-d2594ba0bbe5'::uuid, 'risograph', '3950f9374937972ce4880699245c48be9cf3747d504944ab8afcd33275d879bc'),
  ('6ed363b7-7bf8-4ea4-979f-43a2c83e118f'::uuid, '6ed363b7-7bf8-4ea4-979f-43a2c83e118f'::uuid, 'minimalist', 'a80e5c9d66a0fb068c3c904e29681b094e71bf8dc9ed0f2762bb434fef7d0b49')
) AS seed(task_id, asset_id, style_id, style_revision)
JOIN image_tasks t ON t.id = seed.task_id
JOIN image_assets a ON a.id = seed.asset_id AND a.task_id = t.id AND a.scope_id = t.scope_id
WHERE t.source = 'image-generator' AND t.kind = 'image' AND t.status = 'succeeded'
  AND t.model_id = 'e9a9999f-49db-41de-a4f7-d1a684ada42d'::uuid
  AND t.template_revision = 'apimart-2026-10-26-v2'
  AND t.input_asset_ids = '[]'::jsonb
  AND t.parameters = '{"ratio":"1:1","resolution":"1k"}'::jsonb
  AND t.image_style->>'id' = seed.style_id
  AND t.image_style->>'revision' = seed.style_revision;

-- +goose Down
DROP TABLE image_style_preview_tasks;
