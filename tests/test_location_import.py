"""只测试导表时的位置保留，不依赖真实源表或云服务。"""
import importlib.util
import pathlib
import unittest

spec = importlib.util.spec_from_file_location(
    'xlsx2json', pathlib.Path(__file__).parents[1] / 'tools' / 'xlsx2json.py')
converter = importlib.util.module_from_spec(spec)
spec.loader.exec_module(converter)


class LocationImportTest(unittest.TestCase):
    def setUp(self):
        self.old = {'sourceRecordId': '0001', 'restaurantName': '测试店',
                    'latitude': 39.9, 'longitude': 116.4, 'coordinateSystem': 'gcj02',
                    'address': '测试地址', 'locationName': '地图店名'}

    def test_preserve_when_table_has_no_location(self):
        records = [{'sourceRecordId': '0001', 'restaurantName': '测试店'}]
        self.assertEqual(converter.preserve_locations(records, [self.old]), 1)
        self.assertEqual(records[0], self.old)

    def test_table_coordinates_win_including_invalid_partial_input(self):
        for extra in ({'latitude': '40', 'longitude': '116'}, {'latitude': '40'}):
            record = {'sourceRecordId': '0001', 'restaurantName': '测试店', **extra}
            self.assertEqual(converter.preserve_locations([record], [self.old]), 0)
            self.assertEqual(record['latitude'], '40')

    def test_do_not_copy_location_to_changed_or_removed_stores(self):
        for extra in ({'restaurantName': '新店'}, {'address': '迁址后的地址'}, {'sourceRecordId': '0002'}):
            record = {'sourceRecordId': '0001', 'restaurantName': '测试店', **extra}
            self.assertEqual(converter.preserve_locations([record], [self.old]), 0)
            self.assertNotIn('latitude', record)
        self.assertEqual(converter.preserve_locations([], [self.old]), 0)


if __name__ == '__main__':
    unittest.main()
