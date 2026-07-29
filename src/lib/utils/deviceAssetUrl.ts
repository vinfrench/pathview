import { base } from '$app/paths';

/**
 * Resolve an asset referenced by a device-map JSON.
 *
 * Data URLs and remote URLs are already complete. Root-relative catalogue
 * paths must include SvelteKit's deployment base path when PathView is hosted
 * below the domain root.
 */
export function resolveDeviceAssetUrl(source: string | undefined): string | null {
	const value = source?.trim();
	if (!value) return null;

	if (
		value.startsWith('data:') ||
		value.startsWith('blob:') ||
		/^[a-z][a-z0-9+.-]*:\/\//i.test(value)
	) {
		return value;
	}

	return `${base}/${value.replace(/^\.?\//, '')}`;
}
