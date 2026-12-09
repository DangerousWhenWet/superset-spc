'''
Superset configuration of the `reports` profile (dev/compose-spc.yml): the light dev configuration, plus Celery on
Redis for the report worker and scheduler, a headless browser that loads the pages from the dev web server, and email
to the mail sink (dev/reports/mail_sink.py) instead of a real mail server.
'''
# pylint: disable=wildcard-import,unused-wildcard-import,invalid-name  # a Superset config: module-level settings
from celery.schedules import crontab  # pylint: disable=import-error  # in the Superset image
from superset_config_docker_light import *  # noqa: F401,F403  pylint: disable=import-error

REDIS = 'redis://redis-reports:6379'


class CeleryConfig:  # pylint: disable=too-few-public-methods
    '''Celery on Redis: the scheduler checks the report schedules each minute, the worker runs the reports.'''
    broker_url = f'{REDIS}/0'
    result_backend = f'{REDIS}/1'
    imports = ('superset.sql_lab', 'superset.tasks.scheduler', 'superset.tasks.thumbnails', 'superset.tasks.cache')
    worker_prefetch_multiplier = 1
    task_acks_late = False
    beat_schedule = {'reports.scheduler': {'task': 'reports.scheduler', 'schedule': crontab(minute='*', hour='*')}}


CELERY_CONFIG = CeleryConfig
FEATURE_FLAGS = {**FEATURE_FLAGS, 'ALERT_REPORTS': True}  # noqa: F405  pylint: disable=used-before-assignment
# the worker's browser loads the pages from the web server, by its name in the compose network
WEBDRIVER_BASEURL = 'http://superset-light:8088/'
WEBDRIVER_BASEURL_USER_FRIENDLY = 'http://localhost:9001/'
ALERT_REPORTS_NOTIFICATION_DRY_RUN = False
SMTP_HOST = 'mail-sink'
SMTP_PORT = 1025
SMTP_STARTTLS = False
SMTP_SSL = False
SMTP_USER = ''
SMTP_PASSWORD = ''
SMTP_MAIL_FROM = 'reports@superset-spc.test'
