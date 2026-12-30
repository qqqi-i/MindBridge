from pathlib import Path
import tempfile
import json
import hashlib
import unittest
from unittest.mock import patch
from app.evaluation import day4
from app.evaluation.comparison import DATASET, DIMENSIONS
from app.agent_eval.runner import summarize_comparison


class BlindSummary(unittest.TestCase):
    def setUp(self):
        work=tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.path=Path(work.name)/'agent-comparison.json'
        p=patch.object(day4,'OUT',self.path.parent)
        p.start()
        self.addCleanup(p.stop)
        raw=DATASET.read_bytes()
        rows=[]
        for line in raw.splitlines():
            item=json.loads(line)
            result=dict(judgment=dict(scores={k:4 for k in DIMENSIONS},overallScore=4,
                                     passed=True,criticalFailure=False),
                        routeCorrect=True,riskCorrect=True,latencyMs=30,answer="private")
            rows.append(dict(id=item['id'],rubricProfile='general',multiAgent=result,singleAgent=result,
                             winner='TIE',question='private',judgeReason='private'))
        self.report=dict(evaluationType="blind-paired-multi-agent-vs-single-agent",errors=[],results=rows,
                         metrics=summarize_comparison(rows),dataset=dict(synthetic=True,sha256=hashlib.sha256(raw).hexdigest(),
                         requestedCases=len(rows),comparedCases=len(rows)))

    def read(self):
        self.path.write_text(json.dumps(self.report),encoding='utf8')
        return day4.public_summary()

    def test_aggregate_is_minimal(self):
        data=self.read()['comparison']
        self.assertEqual(data['metrics']['ties'],len(self.report['results']))
        self.assertNotIn("private",str(data))
        self.assertNotIn("results",data)

    def test_corruption_is_local_to_card(self):
        self.report['metrics']['ties']=0
        self.assertEqual(self.read()['issues'],['comparison'])
        self.report['results'][1]['id']=self.report['results'][0]['id']
        self.report['metrics']=summarize_comparison(self.report['results'])
        self.assertNotIn('comparison',self.read())
        self.path.write_text('{',encoding='utf8')
        self.assertEqual(day4.public_summary()['issues'],['comparison'])
