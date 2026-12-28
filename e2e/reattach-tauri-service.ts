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
