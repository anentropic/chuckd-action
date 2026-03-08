const core = require('@actions/core');

async function run() {
  try {
    core.info('chuckd-action: setup starting');
    // Implementation added in Plan 02
    core.info('chuckd-action: setup complete');
  } catch (error) {
    core.setFailed(error.message);
  }
}

module.exports = { run };
run();
