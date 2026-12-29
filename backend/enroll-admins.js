// Explicit one-time enrollment for the original five accounts, independent of later grants.
const mongoose = require('mongoose');
const { connect } = require('./server');
const { ADMIN_EMAILS } = require('./auth');
const { enroll } = require('./roster');

async function main() {
  if (process.argv[2] !== '--apply') {
    console.log('Chưa ghi dữ liệu. Dùng --apply để thêm các hồ sơ còn thiếu.');
    return;
  }
  await connect();
  const added = await enroll(mongoose, ADMIN_EMAILS);
  console.log('Số hồ sơ mới', added.length, added.join(', '));
}

main()
  .catch((err) => {
    console.error('Không thể thêm đại biểu.', err.name, err.code);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
