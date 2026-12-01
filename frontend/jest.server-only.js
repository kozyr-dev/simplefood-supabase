// `server-only` throws when imported outside Next's server bundles, which is
// what Jest does. Server code imports it to keep secrets out of client
// bundles; in tests it's this empty module (jest.config.mjs).
module.exports = {};
