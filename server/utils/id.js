// 邀请码（家庭码）生成与校验
// 自动生成：6 位，排除易混字符 0/O/1/I/L
function genInviteCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

// 自定义家庭码规则：4~12 位，仅字母/数字，统一转大写
// （不放开符号和中文：家长要在登录页、孩子端手输，越简单越好）
const INVITE_CODE_MIN = 4;
const INVITE_CODE_MAX = 12;
const INVITE_CODE_RE = /^[A-Z0-9]{4,12}$/;

// 返回 { code } 或 { error }
//   code  —— 规范化后的大写码
//   error —— 直接给用户看的提示文案
function normalizeInviteCode(raw) {
  const code = String(raw === undefined || raw === null ? '' : raw).trim().toUpperCase();
  if (!code) return { error: '家庭码不能为空' };
  if (code.length < INVITE_CODE_MIN || code.length > INVITE_CODE_MAX)
    return { error: `家庭码需 ${INVITE_CODE_MIN}~${INVITE_CODE_MAX} 位字母或数字` };
  if (!INVITE_CODE_RE.test(code))
    return { error: '家庭码只能用字母和数字（不支持空格、符号和中文）' };
  return { code };
}

module.exports = { genInviteCode, normalizeInviteCode, INVITE_CODE_MIN, INVITE_CODE_MAX };
