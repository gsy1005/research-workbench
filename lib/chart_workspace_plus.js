/* ============================================================
 * 图表工作区 PLUS · chart_workspace_plus.js
 * 在原有 chartWidget 基础上增强：
 *  1) 函数运算：原始 / 环比% / 同比% / 一阶差分 / 移动平均(7/30/90) / 归一化(=100) / Z-score
 *  2) 双序列四则运算：A+B / A−B / A×B / A÷B 生成衍生序列
 *  3) 相关性分析：Pearson 相关系数 / 滚动相关(60) / 散点分布
 *  4) 坐标轴迁移：每条序列可选左轴 / 右轴
 *  5) 坐标轴倒置：左轴、右轴可分别倒置
 * 数据源：window.CHART_SERIES（{id:[[date,val],...]}）+ window.MACRO_CATALOG（[{id,name,unit}]）
 * 用法：chartWorkspacePlus('div-id', ['DGS10','DFII10'])
 * ============================================================ */
(function () {
  var PAL = ['#d4a944', '#5b9bd5', '#4caf7d', '#e5534b', '#b58bd4', '#e8864b', '#4dd0e1', '#f06292'];
  var MAXN = 6;

  function css() {
    if (document.getElementById('cwp-style')) return;
    var st = document.createElement('style');
    st.id = 'cwp-style';
    st.textContent =
      '.cwp{background:#161b26;border:1px solid #262d3d;border-radius:10px;padding:12px 14px;margin-top:12px;font-size:12px;color:#c7cede}' +
      '.cwp select,.cwp button{background:#1c2331;color:#c7cede;border:1px solid #2c3547;border-radius:6px;padding:3px 8px;font-size:12px}' +
      '.cwp button{cursor:pointer}.cwp button:hover{border-color:#d4a944;color:#d4a944}' +
      '.cwp .row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:8px}' +
      '.cwp .lab{color:#8b93a7;font-size:11px}' +
      '.cwp .chips{display:flex;flex-wrap:wrap}.cwp .chip{display:inline-flex;flex-wrap:wrap;gap:6px;align-items:center;background:#1c2331;border:1px solid #2c3547;border-radius:8px;padding:5px 8px;margin:4px 6px 0 0}' +
      '.cwp .chip .dot{width:9px;height:9px;border-radius:50%;display:inline-block}' +
      '.cwp .chip .nm{font-weight:600}' +
      '.cwp .chip .x{cursor:pointer;color:#8b93a7;padding:0 2px}.cwp .chip .x:hover{color:#e5534b}' +
      '.cwp .chart{width:100%;height:330px;margin-top:8px}' +
      '.cwp .corr{width:100%;height:170px;margin-top:6px;display:none}' +
      '.cwp .corrR{color:#d4a944;font-weight:700;font-size:13px}' +
      '.cwp .hint{color:#8b93a7;font-size:11px;margin-top:6px}';
    document.head.appendChild(st);
  }

  function catMap() {
    var m = {};
    (window.MACRO_CATALOG || []).forEach(function (c) { m[c.id] = c; });
    Object.keys(window.CHART_SERIES || {}).forEach(function (k) {
      if (!m[k]) m[k] = { id: k, name: k, unit: '' };
    });
    return m;
  }

  function raw(id, local) {
    if (local && local[id]) return local[id];
    return ((window.CHART_SERIES || {})[id] || []).filter(function (p) { return p[1] != null; });
  }

  /* ---- 函数运算 ---- */
  function applyTf(data, tf, maN) {
    if (!data.length || tf === 'raw') return data;
    var out = [], i, j;
    if (tf === 'mom' || tf === 'diff') {
      for (i = 1; i < data.length; i++) {
        var d = tf === 'diff' ? data[i][1] - data[i - 1][1]
          : (data[i - 1][1] ? (data[i][1] / data[i - 1][1] - 1) * 100 : null);
        if (d != null && isFinite(d)) out.push([data[i][0], +d.toFixed(6)]);
      }
      return out;
    }
    if (tf === 'yoy') { /* 与约365天前、容差±45天内的最近点比较 */
      for (i = 0; i < data.length; i++) {
        var t = new Date(data[i][0]).getTime() - 365 * 864e5, best = null;
        for (j = i - 1; j >= 0; j--) {
          var dt = new Date(data[j][0]).getTime();
          if (Math.abs(dt - t) <= 45 * 864e5) { if (!best || Math.abs(dt - t) < Math.abs(new Date(best[0]).getTime() - t)) best = data[j]; }
          if (dt < t - 45 * 864e5) break;
        }
        if (best && best[1]) out.push([data[i][0], +((data[i][1] / best[1] - 1) * 100).toFixed(6)]);
      }
      return out;
    }
    if (tf === 'ma') {
      var n = maN || 30;
      for (i = n - 1; i < data.length; i++) {
        var s = 0; for (j = i - n + 1; j <= i; j++) s += data[j][1];
        out.push([data[i][0], +(s / n).toFixed(6)]);
      }
      return out;
    }
    if (tf === 'norm') {
      var b = data[0][1];
      return b ? data.map(function (p) { return [p[0], +(p[1] / b * 100).toFixed(4)]; }) : data;
    }
    if (tf === 'z') {
      var vs = data.map(function (p) { return p[1]; }),
        mu = vs.reduce(function (a, c) { return a + c; }, 0) / vs.length,
        sd = Math.sqrt(vs.reduce(function (a, c) { return a + (c - mu) * (c - mu); }, 0) / vs.length) || 1;
      return data.map(function (p) { return [p[0], +((p[1] - mu) / sd).toFixed(4)]; });
    }
    return data;
  }

  /* 正确的对齐实现 */
  function join2(a, b) {
    var m = {}, out = [];
    b.forEach(function (p) { m[p[0]] = p[1]; });
    a.forEach(function (p) { if (m[p[0]] != null) out.push([p[0], p[1], m[p[0]]]); });
    return out;
  }

  function pearson(xs, ys) {
    var n = xs.length; if (n < 5) return null;
    var mx = xs.reduce(function (a, c) { return a + c; }, 0) / n,
      my = ys.reduce(function (a, c) { return a + c; }, 0) / n, sxy = 0, sx = 0, sy = 0, i;
    for (i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sx += (xs[i] - mx) * (xs[i] - mx); sy += (ys[i] - my) * (ys[i] - my); }
    return (sx && sy) ? sxy / Math.sqrt(sx * sy) : null;
  }

  window.chartWorkspacePlus = function (divId, presetIds) {
    css();
    var host = document.getElementById(divId); if (!host) return;
    var CAT = catMap(), LOCAL = {};   /* LOCAL: 衍生序列数据 */
    var items = [];                    /* {id, name, unit, tf, maN, axis, derived} */
    var invL = false, invR = false;
    var corrMode = null;               /* 'roll' | 'scatter' */

    host.innerHTML =
      '<div class="cwp">' +
      ' <div class="row"><span class="lab">添加序列（最多' + MAXN + '个）</span>' +
      '  <select class="pick"></select><button class="add">＋ 添加</button>' +
      '  <span class="lab" style="margin-left:10px">坐标轴</span>' +
      '  <label class="lab"><input type="checkbox" class="invL"> 左轴倒置</label>' +
      '  <label class="lab"><input type="checkbox" class="invR"> 右轴倒置</label></div>' +
      ' <div class="row"><span class="lab">双序列运算</span>' +
      '  <select class="opA"></select><select class="op"><option value="+">＋</option><option value="-">－</option><option value="*">×</option><option value="/">÷</option></select><select class="opB"></select>' +
      '  <button class="mk">生成衍生序列</button></div>' +
      ' <div class="chips"></div>' +
      ' <div class="chart"></div>' +
      ' <div class="row" style="margin-top:8px"><span class="lab">相关性分析</span>' +
      '  <select class="cA"></select><span class="lab">×</span><select class="cB"></select>' +
      '  <button class="corrBtn">计算</button><span class="corrR"></span>' +
      '  <button class="rollBtn">滚动相关(60)</button><button class="scatBtn">散点分布</button></div>' +
      ' <div class="corr"></div>' +
      ' <div class="hint">变换说明：环比=较上一观测值%，同比=较约一年前%，差分=相邻差值，归一化=区间首日=100，Z-score=区间标准化；衍生序列与相关性均按日期对齐后计算。</div>' +
      '</div>';

    var $ = function (s) { return host.querySelector(s); };
    var chart = echarts.init($('.chart')), corrChart = echarts.init($('.corr'));

    /* 序列选择器：只列有数据的 */
    var pick = $('.pick');
    pick.innerHTML = Object.keys(CAT).filter(function (k) {
      return raw(k).length > 0;
    }).map(function (k) {
      return '<option value="' + k + '">' + CAT[k].name + (CAT[k].unit ? '（' + CAT[k].unit + '）' : '') + '</option>';
    }).join('');

    function refreshOpSelects() {
      var opts = items.map(function (it, i) { return '<option value="' + i + '">' + it.name + '</option>'; }).join('');
      ['.opA', '.opB', '.cA', '.cB'].forEach(function (s) { $(s).innerHTML = opts; });
      if (items.length > 1) { $('.opB').value = '1'; $('.cB').value = '1'; }
    }

    function draw() {
      var axes = {}, series = [], legend = [];
      items.forEach(function (it, i) {
        var d = applyTf(raw(it.id, LOCAL), it.tf, it.maN);
        var ax = it.axis === 'R' ? 1 : 0;
        if (!axes[ax]) axes[ax] = [];
        axes[ax].push(it);
        legend.push(it.name);
        series.push({
          name: it.name, type: 'line', yAxisIndex: ax, showSymbol: false, data: d,
          lineStyle: { width: 1.8, color: PAL[i % PAL.length] }, itemStyle: { color: PAL[i % PAL.length] }
        });
      });
      function axConf(idx, inv) {
        return {
          type: 'value', inverse: inv, scale: true,
          axisLabel: { color: '#8b93a7', fontSize: 10 },
          splitLine: { lineStyle: { color: '#222a3a' } }
        };
      }
      chart.setOption({
        backgroundColor: 'transparent', animation: false,
        tooltip: { trigger: 'axis', backgroundColor: '#161b26', borderColor: '#262d3d', textStyle: { color: '#c7cede', fontSize: 11 } },
        legend: { textStyle: { color: '#c7cede', fontSize: 11 }, top: 0, type: 'scroll' },
        grid: { left: 56, right: 56, top: 30, bottom: 44 },
        xAxis: { type: 'time', axisLabel: { color: '#8b93a7', fontSize: 10 }, axisLine: { lineStyle: { color: '#2c3547' } } },
        yAxis: [axConf(0, invL), axConf(1, invR)],
        dataZoom: [{ type: 'slider', height: 14, bottom: 8, borderColor: '#2c3547', backgroundColor: '#1a1f2b', fillerColor: 'rgba(212,169,68,.12)', handleStyle: { color: '#d4a944' }, textStyle: { color: '#8b93a7', fontSize: 9 } }],
        series: series
      }, true);
    }

    function drawCorr() {
      var iA = +($('.cA').value || 0), iB = +($('.cB').value || 0);
      if (!items[iA] || !items[iB]) { $('.corrR').textContent = ''; corrChart.clear(); $('.corr').style.display = 'none'; return; }
      var a = applyTf(raw(items[iA].id, LOCAL), items[iA].tf, items[iA].maN),
        b = applyTf(raw(items[iB].id, LOCAL), items[iB].tf, items[iB].maN);
      var j = join2(a, b);
      var xs = j.map(function (p) { return p[1]; }), ys = j.map(function (p) { return p[2]; });
      var r = pearson(xs, ys);
      $('.corrR').textContent = r == null ? '样本不足' : ('r = ' + r.toFixed(3) + '（n=' + j.length + '）');
      var el = $('.corr');
      if (!corrMode) { el.style.display = 'none'; return; }
      el.style.display = 'block'; corrChart.resize();
      if (corrMode === 'roll') {
        var w = 60, out = [];
        for (var i = w; i <= j.length; i++) {
          var rr = pearson(xs.slice(i - w, i), ys.slice(i - w, i));
          if (rr != null) out.push([j[i - 1][0], +rr.toFixed(4)]);
        }
        corrChart.setOption({
          backgroundColor: 'transparent', animation: false,
          title: { text: '滚动相关（窗口60个观测）', left: 4, top: 0, textStyle: { color: '#8b93a7', fontSize: 11 } },
          grid: { left: 46, right: 16, top: 26, bottom: 20 },
          tooltip: { trigger: 'axis', textStyle: { fontSize: 11 } },
          xAxis: { type: 'time', axisLabel: { color: '#8b93a7', fontSize: 9 } },
          yAxis: { type: 'value', min: -1, max: 1, axisLabel: { color: '#8b93a7', fontSize: 9 }, splitLine: { lineStyle: { color: '#222a3a' } } },
          series: [{ type: 'line', showSymbol: false, data: out, lineStyle: { color: '#d4a944', width: 1.6 }, itemStyle: { color: '#d4a944' }, markLine: { silent: true, symbol: 'none', data: [{ yAxis: 0 }], lineStyle: { color: '#2c3547' }, label: { show: false } } }]
        }, true);
      } else {
        corrChart.setOption({
          backgroundColor: 'transparent', animation: false,
          title: { text: items[iA].name + '（X）× ' + items[iB].name + '（Y）散点', left: 4, top: 0, textStyle: { color: '#8b93a7', fontSize: 11 } },
          grid: { left: 46, right: 16, top: 26, bottom: 20 },
          tooltip: { trigger: 'item', textStyle: { fontSize: 11 }, formatter: function (p) { return j[p.dataIndex][0] + '<br>X: ' + p.data[0] + '　Y: ' + p.data[1]; } },
          xAxis: { type: 'value', scale: true, axisLabel: { color: '#8b93a7', fontSize: 9 }, splitLine: { lineStyle: { color: '#222a3a' } } },
          yAxis: { type: 'value', scale: true, axisLabel: { color: '#8b93a7', fontSize: 9 }, splitLine: { lineStyle: { color: '#222a3a' } } },
          series: [{ type: 'scatter', symbolSize: 5, data: j.map(function (p) { return [p[1], p[2]]; }), itemStyle: { color: '#5b9bd5', opacity: 0.65 } }]
        }, true);
      }
    }

    function renderChips() {
      var tfOpts = [['raw', '原始值'], ['mom', '环比%'], ['yoy', '同比%'], ['diff', '一阶差分'], ['ma', '移动平均'], ['norm', '归一化=100'], ['z', 'Z-score']];
      $('.chips').innerHTML = items.map(function (it, i) {
        var maSel = it.tf === 'ma'
          ? '<select data-i="' + i + '" class="maN">' + [7, 30, 90].map(function (n) { return '<option value="' + n + '"' + (it.maN === n ? ' selected' : '') + '>' + n + '日</option>'; }).join('') + '</select>' : '';
        return '<div class="chip"><span class="dot" style="background:' + PAL[i % PAL.length] + '"></span>' +
          '<span class="nm">' + it.name + '</span>' +
          '<select data-i="' + i + '" class="tf">' + tfOpts.map(function (o) { return '<option value="' + o[0] + '"' + (it.tf === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' + maSel +
          '<select data-i="' + i + '" class="ax"><option value="L"' + (it.axis === 'L' ? ' selected' : '') + '>左轴</option><option value="R"' + (it.axis === 'R' ? ' selected' : '') + '>右轴</option></select>' +
          '<span class="x" data-i="' + i + '">✕</span></div>';
      }).join('') || '<span class="hint">尚未添加序列，从上方选择添加。</span>';
      refreshOpSelects();
    }

    function add(id) {
      if (items.length >= MAXN || !CAT[id]) return;
      if (items.some(function (it) { return it.id === id; })) return;
      items.push({ id: id, name: CAT[id].name + (CAT[id].unit ? '（' + CAT[id].unit + '）' : ''), unit: CAT[id].unit, tf: 'raw', maN: 30, axis: 'L' });
      renderChips(); draw();
    }

    /* 事件 */
    $('.add').onclick = function () { add(pick.value); };
    $('.mk').onclick = function () {
      var iA = +($('.opA').value || 0), iB = +($('.opB').value || 0), op = $('.op').value;
      if (!items[iA] || !items[iB] || items.length >= MAXN) return;
      var a = applyTf(raw(items[iA].id, LOCAL), items[iA].tf, items[iA].maN),
        b = applyTf(raw(items[iB].id, LOCAL), items[iB].tf, items[iB].maN),
        j = join2(a, b);
      var d = j.map(function (p) {
        var v = op === '+' ? p[1] + p[2] : op === '-' ? p[1] - p[2] : op === '*' ? p[1] * p[2] : (p[2] ? p[1] / p[2] : null);
        return v == null || !isFinite(v) ? null : [p[0], +v.toFixed(6)];
      }).filter(Boolean);
      if (!d.length) return;
      var sym = { '+': '＋', '-': '－', '*': '×', '/': '÷' }[op];
      var key = '_drv' + Date.now();
      LOCAL[key] = d;
      var nm = items[iA].name + sym + items[iB].name;
      CAT[key] = { id: key, name: nm, unit: '' };
      items.push({ id: key, name: nm, unit: '', tf: 'raw', maN: 30, axis: 'L', derived: true });
      renderChips(); draw();
    };
    $('.invL').onchange = function () { invL = this.checked; draw(); };
    $('.invR').onchange = function () { invR = this.checked; draw(); };
    $('.corrBtn').onclick = function () { corrMode = null; drawCorr(); };
    $('.rollBtn').onclick = function () { corrMode = 'roll'; drawCorr(); };
    $('.scatBtn').onclick = function () { corrMode = 'scatter'; drawCorr(); };
    $('.chips').addEventListener('change', function (e) {
      var i = +e.target.dataset.i; if (isNaN(i)) return;
      if (e.target.classList.contains('tf')) { items[i].tf = e.target.value; renderChips(); draw(); }
      if (e.target.classList.contains('maN')) { items[i].maN = +e.target.value; draw(); }
      if (e.target.classList.contains('ax')) { items[i].axis = e.target.value; draw(); }
    });
    $('.chips').addEventListener('click', function (e) {
      if (!e.target.classList.contains('x')) return;
      items.splice(+e.target.dataset.i, 1);
      renderChips(); draw();
    });
    window.addEventListener('resize', function () { chart.resize(); corrChart.resize(); });

    (presetIds || []).forEach(add);
    renderChips(); draw();
  };
})();
