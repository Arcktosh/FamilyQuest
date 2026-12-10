import unittest
from controller import parse_snapshot, render_rules, mac, address
A="02:00:00:00:00:01"
B="02:00:00:00:00:02"
C="02:00:00:00:00:03"
class GatewayTest(unittest.TestCase):
    def test_expiry(self):
        value={"version":1,"generated":100000,"devices":[{"mac":A,"enabled":True,"until":150000}]}
        self.assertEqual(parse_snapshot(value,102000),({A},{A:10},True))
        self.assertEqual(parse_snapshot(value,113000),({A},{},False))
        value["devices"][0]["enabled"]=False
        self.assertEqual(parse_snapshot(value,102000),({A},{},True))
    def test_inputs(self):
        for m in ["ff:ff:ff:ff:ff:ff","00:00:00:00:00:00","a; flush ruleset"]:
            with self.assertRaises(ValueError): mac(m)
        for a in ["127.0.0.1","ff02::1","fe80::1%eth0","0.0.0.0"]:
            with self.assertRaises(ValueError): address(a)
    def test_dual_stack(self):
        c={"lan":"lan0","unknownPolicy":"deny","bypass":{B:{"192.168.10.2","fd00::2"}}}
        n={A:{"192.168.10.3","fd00::3"},B:{"192.168.10.2","fd00::2"}}
        rules=render_rules(c,n,{A},{A:5})
        self.assertIn(A+" . 192.168.10.3 timeout 5s",rules)
        self.assertIn(A+" . fd00::3 timeout 5s",rules)
        self.assertIn("outbound counter drop",rules)
        self.assertNotIn("flush ruleset",rules)
    def test_conflict(self):
        c={"lan":"lan0","unknownPolicy":"allow","bypass":{}}
        rules=render_rules(c,{A:{"192.168.10.3"},C:{"192.168.10.3"}},{A},{A:5})
        self.assertNotIn(A+" . 192.168.10.3 timeout",rules)
        self.assertIn("managed_ip4 { 192.168.10.3 }",rules)
        self.assertNotIn("outbound counter drop",rules)
if __name__=="__main__": unittest.main()
