// Deploy guard for the GumaChat engine. Until the switch-over plan in docs/GUMACHAT-ENGINE-SPEC.md
// is followed, a live engine on the same Meta app as admin could answer a buyer twice.
// Set GUMACHAT_ENGINE_ALLOW_DEPLOY=1 to deploy on purpose.
if (process.env.GUMACHAT_ENGINE_ALLOW_DEPLOY === "1") process.exit(0);
console.error(
  [
    "The GumaChat engine is not deployed by default.",
    "Follow the switch-over steps in docs/GUMACHAT-ENGINE-SPEC.md first.",
    "To deploy on purpose, set GUMACHAT_ENGINE_ALLOW_DEPLOY=1 and run the command again.",
  ].join("\n"),
);
process.exit(1);
