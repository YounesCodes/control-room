import TauriService from "@wdio/tauri-service";

type Service = InstanceType<typeof TauriService>;

/** Set the Tauri service up again after the session is reloaded. */
export async function reattachTauriService(
  options: ConstructorParameters<typeof TauriService>[0],
  capabilities: Parameters<Service["before"]>[0],
  browser: Parameters<Service["before"]>[2],
) {
  // The service caches provider metadata by session ID.
  const service = new TauriService(options, capabilities);
  // Its click and input overrides survive a reload. Installing them again nests them,
  // which doubles the time every click takes after each restart.
  Object.defineProperty(service, "installCommandOverrides", { value: () => {} });
  await service.before(capabilities, [], browser);
}

/**
 * Keep the session in the app's only window. The service otherwise asks the app for its
 * active window before every lookup, and a lost reply stalls the test for 30 seconds.
 */
export async function stayInWindow(browser: WebdriverIO.Browser) {
  await browser.switchToWindow(await browser.getWindowHandle());
}

const lookups = [
  "findElement",
  "findElements",
  "findElementFromElement",
  "findElementsFromElement",
];

/**
 * Repeat a lookup that WebKitWebDriver abandoned because the page redrew during it.
 * Lookups inside an element that is itself gone still fail. This survives session reloads.
 */
export function retryInterruptedLookups(browser: WebdriverIO.Browser) {
  const overwrite = browser.overwriteCommand.bind(browser) as unknown as (
    name: string,
    command: (lookup: (...args: string[]) => Promise<unknown>, ...args: string[]) => unknown,
    options: { attachToElement: boolean },
  ) => void;
  for (const name of lookups)
    for (const attachToElement of [false, true])
      overwrite(
        name,
        async (lookup, ...args) => {
          for (let attempt = 1; ; attempt++) {
            try {
              return await lookup(...args);
            } catch (error) {
              const interrupted = String(error).includes("trying to create the node handle");
              if (!interrupted || attempt === 5) throw error;
            }
          }
        },
        { attachToElement },
      );
}
