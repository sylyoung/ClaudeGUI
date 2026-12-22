// Stand-in for Electron in the test builds of scripts/test-configuration.mjs: main-process modules
// under test import it, and the tests never call it.
export const shell = {}
