import { lookup } from "node:dns";
import { BlockList, isIP } from "node:net";
import type { LookupFunction } from "node:net";

// What the IANA lists as not for the public internet, and two addresses that clouds answer on from the inside.
const closed = new BlockList();
for (const range of [
  "0.0.0.0/8",
  "10.0.0.0/8",
  "100.64.0.0/10",
  "127.0.0.0/8",
  "169.254.0.0/16", // Link-local, with the metadata service of AWS, Azure and Google at 169.254.169.254
  "172.16.0.0/12",
  "192.0.0.0/24",
  "192.0.2.0/24",
  "192.88.99.0/24",
  "192.168.0.0/16",
  "198.18.0.0/15",
  "198.51.100.0/24",
  "203.0.113.0/24",
  "224.0.0.0/3", // Multicast, reserved and broadcast
  "168.63.129.16/32", // Azure, for the machines in it
]) {
  const [address, bits] = range.split("/") as [string, string];
  closed.addSubnet(address, Number(bits), "ipv4");
}
// Parts of the public range that carry an IPv4 address inside them, or are for documentation.
closed.addSubnet("2001::", 23, "ipv6");
closed.addSubnet("2001:db8::", 32, "ipv6");
closed.addSubnet("2002::", 16, "ipv6");
closed.addSubnet("3fff::", 20, "ipv6");
/** All public IPv6 addresses are in here. That leaves out ::1, fc00::/7, fe80::/10 and IPv4 written as IPv6. */
const open6 = new BlockList();
open6.addSubnet("2000::", 3, "ipv6");

export const isPublic = (address: string): boolean =>
  isIP(address) === 6 ? open6.check(address, "ipv6") && !closed.check(address, "ipv6") : !closed.check(address);

const refusal = (host: string) => new Error(`Not sent, because ${host} is not on the public internet`);

/** Throws if the host is an address that is not public. For a name, publicLookup decides. */
export function checkHost(host: string): void {
  const address = host.replace(/^\[|\]$/g, "");
  if (isIP(address) && !isPublic(address)) throw refusal(address);
}

/**
 * Looks a name up for a connection, and fails if any of its addresses is not public. The connection goes to what was
 * checked here. Looking first and connecting by name afterwards would let the name change in between.
 */
export const publicLookup: LookupFunction = (host, options, done) => {
  lookup(host, { ...options, all: true }, (error, addresses) => {
    if (error) return done(error, "");
    if (!addresses.every(({ address }) => isPublic(address))) return done(refusal(host), "");
    if (options.all) return done(null, addresses);
    const [first] = addresses;
    done(null, first?.address ?? "", first?.family);
  });
};
