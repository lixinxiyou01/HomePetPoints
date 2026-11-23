// 套装化迁移配套：把玩家手里（背包 + 已穿戴）的下架道具折算退分
// 退分价 = item_template.price；写入 point_transaction（type=adjust），
// 并清空对应库存行、pet_equipment 行与 user_pet.slot_extra。
// 幂等：跑第二遍时没有可退行，自然为空操作。
const pool = require('../server/db');
const { postTransaction } = require('../server/services/account');

const RETIRED = ['scarf', 'hat', 'glasses', 'wings', 'cape', 'spacesuit', 'slot_expand'];

(async () => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [items] = await conn.execute(
      `SELECT id, code, name, price FROM item_template WHERE code IN (${RETIRED.map(() => '?').join(',')})`,
      RETIRED
    );
    if (!items.length) { console.log('没有下架道具，无事可做'); await conn.end(); return; }
    const byId = new Map(items.map((i) => [i.id, i]));

    // 1) 背包退分
    const [inv] = await conn.execute(
      `SELECT id, user_id, item_id, qty FROM inventory WHERE item_id IN (${items.map(() => '?').join(',')}) AND qty > 0`,
      items.map((i) => i.id)
    );
    // 2) 已穿戴的也算持有，退分
    const [worn] = await conn.execute(
      `SELECT user_pet_id, item_id FROM pet_equipment WHERE item_id IN (${items.map(() => '?').join(',')})`,
      items.map((i) => i.id)
    );
    const [petRows] = await conn.execute(
      `SELECT id, user_id, family_id FROM user_pet WHERE id IN (${worn.map(() => '?').join(',') || '0'})`,
      worn.map((w) => w.user_pet_id)
    );
    const petById = new Map(petRows.map((p) => [p.id, p]));

    let refunds = 0, total = 0;
    for (const r of inv) {
      const it = byId.get(r.item_id);
      const amount = it.price * r.qty;
      await postTransaction(conn, {
        familyId: (await conn.execute('SELECT family_id FROM user WHERE id = ?', [r.user_id]))[0][0].family_id,
        userId: r.user_id, delta: amount, type: 'adjust', bizType: 'refund_item',
        remark: `道具下架退分：${it.name}×${r.qty}`, operatorId: r.user_id,
        idempotencyKey: `refund_item_${r.id}_inv`,
      });
      await conn.execute('DELETE FROM inventory WHERE id = ?', [r.id]);
      refunds++; total += amount;
      console.log(`背包退分 user=${r.user_id} ${it.name}×${r.qty} = +${amount}`);
    }
    for (const w of worn) {
      const it = byId.get(w.item_id);
      const pet = petById.get(w.user_pet_id);
      if (!pet) continue;
      await postTransaction(conn, {
        familyId: pet.family_id, userId: pet.user_id, delta: it.price, type: 'adjust', bizType: 'refund_item',
        remark: `配饰下架退分：${it.name}（已穿戴）`, operatorId: pet.user_id,
        idempotencyKey: `refund_item_${w.user_pet_id}_${w.item_id}_worn`,
      });
      refunds++; total += it.price;
      console.log(`穿戴退分 pet=${w.user_pet_id} ${it.name} = +${it.price}`);
    }
    if (worn.length) {
      await conn.execute(
        `DELETE FROM pet_equipment WHERE item_id IN (${items.map(() => '?').join(',')})`,
        items.map((i) => i.id)
      );
    }
    // 槽扩展失去意义，统一关掉（槽扩展道具本身已按库存退分）
    await conn.execute('UPDATE user_pet SET slot_extra = 0 WHERE slot_extra > 0');

    await conn.commit();
    console.log(`完成：${refunds} 笔退分，共 ${total} 分`);
  } catch (e) {
    await conn.rollback();
    console.error('FAILED:', e.message);
    process.exitCode = 1;
  } finally {
    await conn.end();
  }
})();
