import { lookup } from "node:dns";
import { afterEach, expect, test, vi } from "vitest";
import { checkHost, isPublic, publicLookup } from "../src/address.ts";

vi.mock("node:dns", () => ({ lookup: vi.fn() }));
afterEach(() => void vi.resetAllMocks());

test("addresses inside a network are told from public ones", () => {
  const closed = [
    "0.0.0.0", "10.1.2.3", "100.64.0.1", "127.0.0.1", "127.255.255.255", "169.254.169.254", "172.16.0.1", "172.31.255.255",
    "192.168.1.1", "168.63.129.16", "198.18.0.1", "224.0.0.1", "240.0.0.1", "255.255.255.255",
    "::", "::1", "::ffff:127.0.0.1", "::ffff:8.8.8.8", "::127.0.0.1", "64:ff9b::7f00:1", "fc00::1", "fd12::1", "fe80::1", "ff02::1",
    "2001::1", "2001:db8::1", "2002:7f00:1::", "3fff::1", "fd00:ec2::254",
  ];
  expect(closed.filter(isPublic)).toEqual([]);
  const open = ["1.1.1.1", "8.8.8.8", "100.63.255.255", "100.128.0.1", "172.15.0.1", "172.32.0.1", "169.253.0.1", "223.255.255.255", "2606:4700::1111", "2a00:1450:4001::200e"];
  expect(open.filter((address) => !isPublic(address))).toEqual([]);
});

test("a host that is an address is checked, and a name is left for the lookup", () => {
  expect(() => checkHost("[::1]")).toThrow("Not sent, because ::1 is not on the public internet");
  expect(() => checkHost("10.0.0.1")).toThrow();
  checkHost("[2606:4700::1111]");
  checkHost("internal.example.com");
});

test("a name is refused if any of its addresses is not public", async () => {
  const ask = (addresses: string[], all: boolean) => {
    vi.mocked(lookup).mockImplementation(((_: string, __: object, done: (error: null, found: object[]) => void) =>
      done(null, addresses.map((address) => ({ address, family: address.includes(":") ? 6 : 4 })))) as unknown as typeof lookup);
    return new Promise((resolve) => publicLookup("example.com", { all }, (error, ...found) => resolve(error?.message ?? found)));
  };
  expect(await ask(["8.8.8.8", "2606:4700::1111"], true)).toEqual([[{ address: "8.8.8.8", family: 4 }, { address: "2606:4700::1111", family: 6 }]]);
  expect(await ask(["8.8.8.8"], false)).toEqual(["8.8.8.8", 4]);
  const refusal = "Not sent, because example.com is not on the public internet";
  expect(await ask(["8.8.8.8", "169.254.169.254"], true)).toBe(refusal);
  expect(await ask(["::1"], false)).toBe(refusal);
});
