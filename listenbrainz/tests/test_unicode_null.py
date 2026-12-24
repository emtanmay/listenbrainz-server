import unittest

from listenbrainz.webserver.errors import APIBadRequest
from listenbrainz.webserver.views.api_tools import check_for_unicode_null_recursively


class TestUnicodeNull(unittest.TestCase):
    def test_nested_values(self):
        for value in ["a\x00", ["a\x00"], [{"title": "a\x00"}], [["a\x00"]]]:
            with self.subTest(value=value), self.assertRaises(APIBadRequest):
                check_for_unicode_null_recursively({"data": value})

    def test_valid_nested_values(self):
        check_for_unicode_null_recursively({"data": [[None, 1, True], {"title": "音楽"}]})
