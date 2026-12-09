'''
A mail server for the `reports` profile (dev/compose-spc.yml) that sends nothing: it saves each message as
<time>.eml, and each image or attachment in it as <time>-<part>-<name>, in the directory given as the argument.

Uses smtpd, which Python 3.11 (the Superset image) still has; it was removed in Python 3.12.
'''
import asyncore  # pylint: disable=deprecated-module
import email
import pathlib as pl
import re
import smtpd  # pylint: disable=deprecated-module
import sys
import time
import warnings

warnings.filterwarnings('ignore', category=DeprecationWarning)
OUT = pl.Path(sys.argv[1] if len(sys.argv) > 1 else '/out')


class Sink(smtpd.SMTPServer):
    '''Saves the messages instead of sending them.'''

    def process_message(self, peer, mailfrom, rcpttos, data, **kwargs):
        stamp = time.strftime('%Y%m%d-%H%M%S')
        (OUT / f'{stamp}.eml').write_bytes(data)
        message = email.message_from_bytes(data)
        for index, part in enumerate(message.walk()):
            if part.get_content_maintype() == 'image' or part.get_filename():
                # Superset names an inline image after the report, e.g. "... X-bar/R by sample ..."
                name = re.sub(r'[^\w.-]+', '_', part.get_filename() or str(index)).strip('_')[:80]
                extension = f'.{part.get_content_subtype()}' if part.get_content_maintype() == 'image' else ''
                (OUT / f'{stamp}-{index}-{name}{extension}').write_bytes(part.get_payload(decode=True))
        print(f'saved {stamp}: {message["Subject"]} to {", ".join(rcpttos)}', flush=True)


if __name__ == '__main__':
    Sink(('0.0.0.0', 1025), None)
    print(f'mail sink: saving messages in {OUT}', flush=True)
    asyncore.loop()
