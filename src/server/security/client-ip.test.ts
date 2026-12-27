import { describe, expect, it } from "vitest";
import { clientNetwork } from "./client-ip";

describe("clientNetwork (D-64)", () => {
  it.each([
    ["203.0.113.7", "203.0.113.0/24"],
    ["2001:db8:1:2:3:4:5:6", "2001:db8:1:2::/64"],
    ["2001:0DB8:0001:0002::", "2001:db8:1:2::/64"],
    ["2001:db8::1", "2001:db8:0:0::/64"],
    ["::1", "0:0:0:0::/64"],
    ["fe80::1%eth0", "fe80:0:0:0::/64"],
    ["::ffff:203.0.113.7", "203.0.113.0/24"],
    ["::ffff:cb00:7107", "203.0.113.0/24"],
    ["desconocida", "desconocida"],
  ])("%s -> %s", (ip, network) => {
    expect(clientNetwork(ip)).toBe(network);
  });
});
