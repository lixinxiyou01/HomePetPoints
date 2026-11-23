-- 给商城道具补图标标识
-- 约定：avatar_key = code，前端按 /assets/items/<avatar_key>.png 取图；
--       文件缺失时前端自动回退到 emoji，因此新增道具不填也能用。
UPDATE item_template
   SET avatar_key = code
 WHERE code IN ('fish', 'milk', 'cake', 'soap', 'ball', 'nest',
                'scarf', 'hat', 'cape', 'spacesuit', 'dye', 'slot_expand');
