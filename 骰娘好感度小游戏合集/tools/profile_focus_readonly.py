"""One read-only scan; split the eight estate fields of one anonymous writer."""
import argparse
import json
import re
import sys

from analyze_storage_readonly import scan


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('database')
    parser.add_argument('--fingerprint', default='eba1ea82e775dffb')
    args=parser.parse_args()
    if not re.fullmatch('[0-9a-f]{16}',args.fingerprint):
        parser.error('Expected the anonymous 16-character hexadecimal fingerprint')
    try:
        result=scan(args.database,progress=False,profile_composition=True,composition_limit=0)
        rows=result['latestProfileComposition']['largest']
        output={'readOnly':True,'complete':result['complete'],'issue':result['issue'],
                'databaseBytes':result['initialBytes'],'diskFreeBytes':result['diskFreeBytes'],
                'elapsedSeconds':result['elapsedSeconds'],
                'profile':next((row for row in rows if row['keyFingerprint']==args.fingerprint),None),
                'note':'One scan; fixed field labels and size/count metadata only. No values, identities, copies, writes, JS execution or service control.'}
    except (OSError,ValueError,KeyError) as exc:
        output={'readOnly':True,'complete':False,'issue':type(exc).__name__}
    print(json.dumps(output,ensure_ascii=True,indent=2))
    return 0 if output['complete'] else 2


if __name__=='__main__':
    sys.exit(main())
