import importlib.util
import pathlib
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('subnet', pathlib.Path(__file__).with_name('check-private-subnet.py'))
subnet = importlib.util.module_from_spec(spec)
spec.loader.exec_module(subnet)


class SubnetTests(unittest.TestCase):
    def test_available_candidate(self):
        self.assertEqual(subnet.validate('10.123.45.0/28', [{'IPAM': {'Config': [{'Subnet': '172.22.0.0/16'}]}}], [{'dst': 'default'}, {'dst': '10.123.44.0/24'}])['status'], 'available')

    def test_overlapping_docker_supernet_or_exact_route_blocked(self):
        for network, routes in [([{'IPAM': {'Config': [{'Subnet': '10.123.0.0/16'}]}}], []), ([], [{'dst': '10.123.45.7/32'}]), ([], [{'dst': '10.0.0.0/8'}])]:
            with self.subTest(network=network, routes=routes), self.assertRaisesRegex(ValueError, 'overlaps'):
                subnet.validate('10.123.45.0/28', network, routes)

    def test_rejects_non_rfc1918_and_wrong_prefix(self):
        for candidate in ('127.0.0.0/28', '100.64.0.0/28', '198.51.100.0/28', '10.0.0.0/16', 'fd00::/64', '10.1.2.3/28'):
            with self.subTest(candidate=candidate), self.assertRaises(ValueError):
                subnet.validate(candidate, [], [])

    def test_incomplete_inventory_blocks(self):
        with patch.object(subnet, 'query', side_effect=['id', '[]', '[{"dst":"default"}]']), patch('sys.argv', ['check-private-subnet.py', '10.123.45.0/28']):
            self.assertEqual(subnet.main(), 1)


if __name__ == '__main__':
    unittest.main()
