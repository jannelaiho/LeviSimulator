// Browsers without a browser, for node --import before the suite's preload: a page tells whether its context was guarded.
import { chromium, firefox, webkit } from "playwright";

for (const type of [chromium, firefox, webkit]) {
  type.launch = async () => ({
    async newContext() {
      const page = { addInitScript() {}, setDefaultTimeout() {}, goto() {} };
      return {
        async exposeBinding(_name, call) {
          page.hold = call;
        },
        async addInitScript() {},
        async route() {
          page.guarded = true;
        },
        newPage: async () => page,
      };
    },
    async newPage(options) {
      return (await this.newContext(options)).newPage();
    },
  });
}
