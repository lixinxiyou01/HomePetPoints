// 积分记账核心服务
// 设计严格遵循 PRD：
//  - 流水只追加（NFR-10），撤销用反向流水（reversed_tx_id 指向原流水），不 UPDATE 原记录
//  - 单事务「校验余额 -> 写流水 -> 乐观锁更新余额」（NFR-11）
//  - 幂等：idempotency_key UNIQUE，重复提交返回首次结果
//  - 扣分不允许负余额，扣至 0 并备注应扣/实扣差额（FR-032 / EX-02）
const pool = require('../db');
const config = require('../config');
const { Err } = require('../utils/response');

// 在一个事务连接内执行 fn(conn)；自动提交/回滚
async function withTransaction(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

// 幂等预检：若幂等键已存在，返回首次记账结果（先于一切业务校验，保证重试安全）
async function getIdempotentResult(idempotencyKey) {
  const [rows] = await pool.execute(
    'SELECT id AS txId, delta, balance_after AS balanceAfter FROM point_transaction WHERE idempotency_key = ?',
    [idempotencyKey]
  );
  return rows.length ? rows[0] : null;
}

// 写入一笔积分变动（必须在事务 conn 内调用）
// p: { familyId, userId, ruleId?, ruleName?, delta, type, bizType?, bizId?, remark?, operatorId, idempotencyKey, reversedTxId? }
async function postTransaction(conn, p) {
  // 1) 幂等预检
  const [existing] = await conn.execute(
    'SELECT id, delta, balance_after FROM point_transaction WHERE idempotency_key = ?',
    [p.idempotencyKey]
  );
  if (existing.length) {
    return { duplicated: true, txId: existing[0].id, balanceAfter: existing[0].balance_after, delta: existing[0].delta };
  }

  // 2) 取账户并加行锁
  const [acc] = await conn.execute(
    'SELECT id, user_id, balance, total_earn, total_spend, version FROM account WHERE user_id = ? FOR UPDATE',
    [p.userId]
  );
  if (!acc.length) throw { code: Err.NOTFOUND, msg: '账户不存在' };
  const account = acc[0];

  let delta = p.delta;
  let balanceAfter = account.balance + delta;
  let remark = p.remark || null;

  // 3) 不允许负余额：扣至 0，备注差额
  if (balanceAfter < 0) {
    const actualDeduct = account.balance; // 实际只能扣这么多
    remark = (remark ? remark + '；' : '') + `应扣 ${-delta}，实际扣 ${actualDeduct}`;
    delta = -actualDeduct;
    balanceAfter = 0;
  }

  // 4) 乐观锁更新余额与累计
  const [upd] = await conn.execute(
    `UPDATE account
       SET balance = ?,
           total_earn = total_earn + ?,
           total_spend = total_spend + ?,
           version = version + 1
     WHERE user_id = ? AND version = ?`,
    [
      balanceAfter,
      delta > 0 ? delta : 0,
      delta < 0 ? -delta : 0,
      p.userId,
      account.version,
    ]
  );
  if (upd.affectedRows === 0) throw { code: Err.CONFLICT, msg: '并发冲突，请重试' };

  // 5) 写流水（只追加；撤销场景通过 reversed_tx_id 指向原流水标记，不修改原记录）
  //    biz_at：业务归属时间（仅申请类传入，按申请提交时间归属；其余留空由 created_at 兜底）
  let ins;
  try {
    const cols = [
      'family_id', 'user_id', 'rule_id', 'rule_name_snapshot', 'delta', 'type', 'biz_type', 'biz_id',
      'balance_after', 'remark', 'operator_id', 'idempotency_key', 'reversed_tx_id',
    ];
    const vals = [
      p.familyId, p.userId, p.ruleId || null, p.ruleName || null, delta, p.type,
      p.bizType || null, p.bizId || null, balanceAfter, remark, p.operatorId,
      p.idempotencyKey, p.reversedTxId || null,
    ];
    if (p.bizAt) { cols.push('biz_at'); vals.push(p.bizAt); }
    [ins] = await conn.execute(
      `INSERT INTO point_transaction (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
      vals
    );
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') {
      const [dup] = await conn.execute(
        'SELECT id, delta, balance_after FROM point_transaction WHERE idempotency_key = ?',
        [p.idempotencyKey]
      );
      return { duplicated: true, txId: dup[0].id, balanceAfter: dup[0].balance_after, delta: dup[0].delta };
    }
    throw e;
  }

  return { duplicated: false, txId: ins.insertId, balanceAfter, delta };
}

// 撤销一笔流水（反向流水，5 分钟内，权限受控）
// role: 'owner' 可撤任意；'guardian' 仅本人；'child' 禁止
async function reverseTransaction({ familyId, txId, operatorId, role }) {
  return withTransaction(async (conn) => {
    const [rows] = await conn.execute(
      `SELECT id, user_id, rule_id, rule_name_snapshot, delta, type, operator_id, created_at
         FROM point_transaction WHERE id = ? AND family_id = ?`,
      [txId, familyId]
    );
    if (!rows.length) throw { code: Err.NOTFOUND, msg: '流水不存在' };

    const t = rows[0];

    // 已被撤销（存在 reversed_tx_id 指向它的反向流水）
    const [rev] = await conn.execute(
      'SELECT id FROM point_transaction WHERE reversed_tx_id = ? LIMIT 1',
      [t.id]
    );
    if (rev.length) throw { code: Err.CONFLICT, msg: '该流水已撤销' };

    // 权限校验
    if (role === 'child') throw { code: Err.FORBIDDEN, msg: '孩子不能撤销流水' };
    if (role === 'guardian' && t.operator_id !== operatorId)
      throw { code: Err.FORBIDDEN, msg: '只能撤销自己记的流水' };

    // 时间窗口（5 分钟）
    const mins = (Date.now() - new Date(t.created_at).getTime()) / 60000;
    if (mins > config.reverseWindowMinutes)
      throw { code: Err.CONFLICT, msg: '已超过可撤销时限（5 分钟）' };

    const idem = `reverse_${t.id}_${operatorId}_${Math.floor(Date.now() / 1000)}`;
    const res = await postTransaction(conn, {
      familyId,
      userId: t.user_id,
      ruleId: t.rule_id,
      ruleName: t.rule_name_snapshot,
      delta: -t.delta,
      type: t.type,
      bizType: 'reverse',
      bizId: t.id,
      remark: `撤销流水 #${t.id}`,
      operatorId,
      idempotencyKey: idem,
      reversedTxId: t.id,
    });

    return { txId: res.txId, balanceAfter: res.balanceAfter };
  });
}

// 每日某规则已计入次数（grant/apply），用于每日上限校验
async function getDailyRuleCount(conn, userId, ruleId) {
  const [r] = await conn.execute(
    `SELECT COUNT(*) AS c FROM point_transaction
       WHERE user_id = ? AND rule_id = ? AND type IN ('grant','apply') AND DATE(created_at) = CURDATE()`,
    [userId, ruleId]
  );
  return r[0].c;
}

// 对账：返回余额与流水汇总不一致的用户（PRD FR-037 / 对账 SQL）
async function reconcile() {
  const [bad] = await pool.query(
    `SELECT a.user_id, a.balance, COALESCE(SUM(t.delta),0) AS tx_sum
       FROM account a
       LEFT JOIN point_transaction t ON t.user_id = a.user_id
      GROUP BY a.user_id, a.balance
     HAVING a.balance <> COALESCE(SUM(t.delta),0)`
  );
  return bad;
}

module.exports = { withTransaction, postTransaction, getIdempotentResult, reverseTransaction, getDailyRuleCount, reconcile };
