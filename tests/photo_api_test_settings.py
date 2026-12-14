from livetakeoff.settings.dev import *
DATABASES = {'default': {**DATABASES['default'], 'TEST': {'NAME': 'test_lto_native_photos_20261208'}}}
assert DATABASES['default']['HOST'] in ('localhost', '127.0.0.1')
DISABLE_EMAIL_NOTIFICATIONS = True
DISABLE_SMS_NOTIFICATIONS = True
PORTSIDE_WEBHOOK_ENABLED = False
DEFAULT_FILE_STORAGE = 'django.core.files.storage.FileSystemStorage'
# The acceptance test overrides the image field storage with a temporary directory.
MEDIA_ROOT = '/tmp/lto-native-photo-test-media'
