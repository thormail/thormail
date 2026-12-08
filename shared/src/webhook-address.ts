import { BlockList, isIP } from 'node:net';

export const MAX_WEBHOOK_URL_LENGTH = 2_048;

/** The addresses that are not of the public internet: this computer, its networks, the data of a cloud server, and reserved ones. */
const NOT_PUBLIC_V4 = new BlockList();
for (const [network, prefix] of [
    ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
    ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
    ['224.0.0.0', 4], ['240.0.0.0', 4]
] as const) NOT_PUBLIC_V4.addSubnet(network, prefix, 'ipv4');

/** Public IPv6 is only this range. The rest has the private networks, and the ways to write an IPv4 address inside an IPv6 one. */
const PUBLIC_V6 = new BlockList();
PUBLIC_V6.addSubnet('2000::', 3, 'ipv6');
/** Inside that range: tunnels that carry an IPv4 address, and the addresses of the examples. */
const NOT_PUBLIC_V6 = new BlockList();
for (const [network, prefix] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) NOT_PUBLIC_V6.addSubnet(network, prefix, 'ipv6');

/** @param address An IP address, not a name. */
export function isPublicAddress(address: string): boolean {
    const version = isIP(address);
    if (version === 4) return !NOT_PUBLIC_V4.check(address, 'ipv4');
    return version === 6 && PUBLIC_V6.check(address, 'ipv6') && !NOT_PUBLIC_V6.check(address, 'ipv6');
}

/** The host without the brackets of an IPv6 address. */
export const hostOf = (url: URL): string => url.hostname.replace(/^\[|\]$/g, '');

/**
 * The address where an application wants to know the status of its messages, in its normal form. Undefined if it is not valid.
 * A name is checked again when a worker connects, because it can point to another place by then.
 */
export function parseWebhookUrl(value: unknown): string | undefined {
    if (typeof value !== 'string' || value.length > MAX_WEBHOOK_URL_LENGTH) return undefined;
    const url = URL.parse(value);
    if (url?.protocol !== 'https:' || url.username || url.password) return undefined;
    const host = hostOf(url);
    if (isIP(host) ? !isPublicAddress(host) : /(?:^|\.)localhost\.?$/.test(host)) return undefined;
    // The part after # never leaves the one who calls.
    url.hash = '';
    return url.href.length > MAX_WEBHOOK_URL_LENGTH ? undefined : url.href;
}
