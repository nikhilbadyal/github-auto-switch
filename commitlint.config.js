export default {
  extends: ['@commitlint/config-conventional'],
  // Dependabot writes its own messages, with long lines and a capital letter.
  ignores: [(message) => message.includes('\nSigned-off-by: dependabot[bot] <support@github.com>')],
};
