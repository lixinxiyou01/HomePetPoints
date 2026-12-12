-- -------------------------------------------------------------
-- 三张答题表的 type 枚举增加 'read'（阅读理解，第 6 类题型）
--   quiz_attempt : 每次交卷的作答记录
--   quiz_wrong   : 错题本（阅读理解错题会记入，但暂不自动复测）
--   quiz_draft   : 续答草稿
-- 幂等：重复执行只是把枚举再写一遍同样的值。
-- -------------------------------------------------------------
ALTER TABLE quiz_attempt
  MODIFY type ENUM('math','poem','idiom','word','wordcraft','read') NOT NULL;

ALTER TABLE quiz_wrong
  MODIFY type ENUM('math','poem','idiom','word','wordcraft','read') NOT NULL;

ALTER TABLE quiz_draft
  MODIFY type ENUM('math','poem','idiom','word','wordcraft','read') NOT NULL;
