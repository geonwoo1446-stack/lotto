// 오래 걸리는 계산을 화면과 따로 돌려, 폰에서도 버튼이 멈추지 않게 한다.
import { analyze } from './analysis.js';
import { estimatePercent } from './core.js';

const jobs = {
  analyze: ({ draws, recent, sims }) => analyze(draws, recent, sims),
  estimate: ({ options, samples }) => estimatePercent(options, samples),
};

onmessage = ({ data }) => {
  try {
    postMessage({ id: data.id, result: jobs[data.job](data.input) });
  } catch (e) {
    postMessage({ id: data.id, error: e.message });
  }
};
