(function (global) {
  'use strict';

  const escapeHtml = value => String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const normalize = value => String(value == null ? '' : value)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  const PART_NO = /part\s*(?:no(?:\.|\b)|number\b|code\b)|product\s*(?:no|number|code)\b|item\s*(?:no|number|code)\b|\bsku\b/i;
  const PART_COLUMN = new RegExp(PART_NO.source + '|^sr\\.?\\s*no\\.?\\s*2$', 'i');
  const SCHEDULE_COLUMN = /total\s*schedule|customer\s*schedule|schedule(?:d)?\s*(?:qty|quantity)|(?:planned|target)\s*(?:qty|quantity)/i;
  const COMPLETION_COLUMN = /(?:total\s*)?completion\s*(?:qty|quantity)|completed\s*(?:qty|quantity)|actual\s*(?:production|output|qty|quantity)|(?:total\s*)?production\s*(?:qty|quantity|output)|produced\s*(?:qty|quantity)/i;
  const GREEN_HOLLOW_COLUMN = /green\s*hollow.*(?:stock|stack)|total\s*green\s*hollow/i;
  const RISK_COLUMN = /shortage|reason|status|remarks?|critical|risk|availability|material|hold|delay|due|delivery|dispatch|quality|rejection|block/i;
  const RISK_QUANTITY_COLUMN = /shortage|shortfall|backlog|pending|hold|rejected|rejection|days to cover|days remaining|gap|variance/i;
  const SEVERE_SIGNAL = /\bcritical\b|\bshort(?:age|fall)?\b|\bunavailable\b|\bnot available\b|\bno stock\b|\bblocked\b|\boverdue\b|\bdelayed\b|\bon hold\b|\bhold\b/i;
  const REVIEW_SIGNAL = /\brisk\b|\bwatch\b|\breview\b|\bcheck\b|\bdelay\b|\blate\b|\bpending\b|\bnot in plan\b|\bunplanned\b/i;

  function parseDate(value) {
    if (value instanceof Date && Number.isFinite(+value)) {
      return new Date(value.getFullYear(), value.getMonth(), value.getDate());
    }
    if (typeof value !== 'string') return null;
    const text = value.trim();
    let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (match) {
      const date = new Date(+match[1], +match[2] - 1, +match[3]);
      return date.getFullYear() === +match[1] && date.getMonth() === +match[2] - 1 &&
        date.getDate() === +match[3] ? date : null;
    }
    match = text.match(/^(\d{1,2})[/. -](\d{1,2})[/. -](\d{4})$/);
    if (match) {
      const date = new Date(+match[3], +match[2] - 1, +match[1]);
      return date.getFullYear() === +match[3] && date.getMonth() === +match[2] - 1 &&
        date.getDate() === +match[1] ? date : null;
    }
    const parsed = new Date(text);
    if (!isNaN(+parsed)) return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
    return null;
  }

  function historicalCriticalSignal(value, header) {
    const text = String(value || '').trim();
    const riskContext = /critical|shortage|shortfall|blocked|unavailable/i.test(text + ' ' + header);
    if (/\b(?:not|no|without)\s+(?:past[\s-]?due|overdue)\b/i.test(text)) return false;
    return /\b(?:past|previous|historical|earlier|was)\b.{0,24}\bcritical\b/i.test(text) ||
      /\bcritical\b.{0,24}\b(?:previously|in the past|earlier)\b/i.test(text) ||
      /\bpast[\s-]?due\b|\boverdue\b/i.test(text) ||
      (riskContext && /\b(?:resolved|cleared|closed|completed)\b/i.test(text));
  }

  function number(value) {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value !== 'string') return null;
    const cleaned = value.replace(/,/g, '').trim();
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function formatQty(value) {
    const parsed = number(value);
    return parsed == null ? '—' : parsed.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  }

  function column(sheet, pattern) {
    return sheet.head.findIndex(header => pattern.test(String(header || '').trim()));
  }

  function findSheet(sheets, pattern, required) {
    return sheets.find(sheet =>
      pattern.test(sheet.name) && required.every(regex => column(sheet, regex) >= 0)
    );
  }

  function findSummary(sheets) {
    const candidates = sheets.filter(sheet =>
      column(sheet, PART_COLUMN) >= 0 &&
      column(sheet, SCHEDULE_COLUMN) >= 0 &&
      column(sheet, COMPLETION_COLUMN) >= 0
    );
    candidates.sort((left, right) => {
      const score = sheet => (/(summ|overview|production plan|part plan)/i.test(sheet.name) ? 10 : 0) +
        (column(sheet, /^(customer name|customers|customer)$/i) >= 0 ? 2 : 0) +
        (column(sheet, /days to cover|due date|shortage|balance/i) >= 0 ? 1 : 0);
      return score(right) - score(left);
    });
    return candidates[0] || null;
  }

  function keyFor(row, customerIndex, partIndex) {
    const part = normalize(row[partIndex]);
    if (!part) return '';
    const customer = customerIndex >= 0 ? normalize(row[customerIndex]) : '';
    return customer + '|' + part;
  }

  function addNumeric(target, key, value) {
    const parsed = number(value);
    if (parsed == null) return;
    target[key] = (target[key] == null ? 0 : target[key]) + parsed;
  }

  function indexSheet(sheet, cols, numericFields, textFields) {
    const index = new Map();
    if (!sheet || cols.part < 0) return index;
    sheet.rows.forEach(row => {
      const key = keyFor(row, cols.customer, cols.part);
      if (!key) return;
      let item = index.get(key);
      if (!item) {
        item = { _rows: 0 };
        index.set(key, item);
      }
      item._rows += 1;
      numericFields.forEach(field => addNumeric(item, field.name, row[field.index]));
      textFields.forEach(field => {
        const value = String(row[field.index] == null ? '' : row[field.index]).trim();
        if (value && !item[field.name]) item[field.name] = value;
      });
    });
    return index;
  }

  function rowKeyCols(sheet) {
    return {
      customer: column(sheet, /^(customer name|customers|customer)$/i),
      part: column(sheet, PART_COLUMN)
    };
  }

  function numericField(sheet, name, pattern) {
    return { name: name, index: column(sheet, pattern) };
  }

  function textField(sheet, name, pattern) {
    return { name: name, index: column(sheet, pattern) };
  }

  function sumFields(sheet, definitions) {
    return definitions.filter(field => field.index >= 0);
  }

  function stringFields(sheet, definitions) {
    return definitions.filter(field => field.index >= 0);
  }

  function buildSupportIndex(sheet, numericDefinitions, textDefinitions) {
    if (!sheet) return new Map();
    return indexSheet(
      sheet,
      rowKeyCols(sheet),
      sumFields(sheet, numericDefinitions(sheet)),
      stringFields(sheet, textDefinitions ? textDefinitions(sheet) : [])
    );
  }

  function lookup(index, customer, partNo) {
    return index.get(normalize(customer) + '|' + normalize(partNo)) || null;
  }

  function findRelatedSheet(sheets, namePattern, requiredColumns, fallbackColumns) {
    const named = findSheet(sheets, namePattern, requiredColumns);
    if (named) return named;
    return sheets.find(sheet =>
      !/(summ|overview)/i.test(sheet.name) &&
      requiredColumns.every(regex => column(sheet, regex) >= 0) &&
      fallbackColumns.some(regex => column(sheet, regex) >= 0)
    ) || null;
  }

  function signalSeverity(value, header) {
    const text = String(value || '').trim();
    if (!text || number(text) != null) return '';
    if (/\b(?:no|not|without)\s+(?:critical|shortage|shortfall|delay(?:ed)?|overdue|hold|risk)\b/i.test(text) ||
      /\b(?:shortage|shortfall|delay|hold)\b.{0,24}\b(?:resolved|cleared|closed|complete)\b/i.test(text)) return '';
    if (/\bn\/a\b|\bnot applicable\b/i.test(text) &&
      /shortage|reason|material|avail/i.test(header)) return 'critical';
    if (SEVERE_SIGNAL.test(text)) return 'critical';
    return REVIEW_SIGNAL.test(text) ? 'review' : '';
  }

  function quantitySignalSeverity(value, header) {
    if (/gap|variance/i.test(header)) return value === 0 ? '' : 'review';
    if (value <= 0) return '';
    if (/shortage|shortfall/i.test(header)) return 'critical';
    if (/days to cover|days remaining/i.test(header)) return value <= 3 ? 'critical' : value <= 7 ? 'review' : '';
    return 'review';
  }

  function buildSourceSignalIndex(sheets) {
    const index = new Map();
    sheets.forEach(sheet => {
      const keyCols = rowKeyCols(sheet);
      if (keyCols.part < 0) return;
      const unitColumn = column(sheet, /^(uom|unit|qty unit|quantity unit|unit of measure)$/i);
      const dateColumns = [];
      const greenColumns = [];
      const signalColumns = [];
      const quantitySignalColumns = [];
      sheet.head.forEach((header, columnIndex) => {
        const label = String(header || '').trim();
        if (/due date|delivery date|dispatch date|required date|commit date/i.test(label)) {
          dateColumns.push({ index: columnIndex, header: label });
        }
        if (GREEN_HOLLOW_COLUMN.test(label)) {
          greenColumns.push({ index: columnIndex, header: label });
        }
        if (RISK_COLUMN.test(label)) {
          signalColumns.push({ index: columnIndex, header: label });
        }
        if (RISK_QUANTITY_COLUMN.test(label)) {
          quantitySignalColumns.push({ index: columnIndex, header: label });
        }
      });
      if (!dateColumns.length && !greenColumns.length && !signalColumns.length && !quantitySignalColumns.length) return;

      sheet.rows.forEach(row => {
        const key = keyFor(row, keyCols.customer, keyCols.part);
        if (!key) return;
        let facts = index.get(key);
        if (!facts) {
          facts = { greenEntries: [], signals: [], pastSignals: [], metrics: [], dates: [], seenGreen: new Set(), seenSignals: new Set(), seenPastSignals: new Set(), seenMetrics: new Set(), seenDates: new Set() };
          index.set(key, facts);
        }
        dateColumns.forEach(item => {
          const raw = row[item.index];
          const date = parseDate(raw);
          const value = raw instanceof Date && !isNaN(+raw)
            ? raw.toLocaleDateString('en-IN')
            : typeof raw === 'string' ? raw.trim() : '';
          if (!value) return;
          const identity = sheet.name + '|' + item.header + '|' + value;
          if (facts.seenDates.has(identity)) return;
          facts.seenDates.add(identity);
          facts.dates.push({ sheet: sheet.name, header: item.header, value: value, date: date });
        });
        greenColumns.forEach(item => {
          const value = number(row[item.index]);
          if (value == null) return;
          const unitExplicit = unitColumn >= 0 && row[unitColumn] != null && String(row[unitColumn]).trim() !== '';
          const unit = unitExplicit ? String(row[unitColumn]).trim() : 'workbook units';
          const identity = sheet.name + '|' + item.header + '|' + value + '|' + normalize(unit);
          if (facts.seenGreen.has(identity)) return;
          facts.seenGreen.add(identity);
          facts.greenEntries.push({ sheet: sheet.name, header: item.header, value: value, unit: unit, unitExplicit: unitExplicit });
        });
        signalColumns.forEach(item => {
          const value = String(row[item.index] == null ? '' : row[item.index]).trim();
          if (historicalCriticalSignal(value, item.header)) {
            const identity = sheet.name + '|' + item.header + '|' + value;
            if (!facts.seenPastSignals.has(identity)) {
              facts.seenPastSignals.add(identity);
              facts.pastSignals.push({ sheet: sheet.name, header: item.header, value: value });
            }
          }
          const severity = signalSeverity(value, item.header);
          if (!severity) return;
          const identity = sheet.name + '|' + item.header + '|' + value;
          if (facts.seenSignals.has(identity)) return;
          facts.seenSignals.add(identity);
          facts.signals.push({ sheet: sheet.name, header: item.header, value: value, severity: severity });
        });
        quantitySignalColumns.forEach(item => {
          const value = number(row[item.index]);
          if (value == null) return;
          const severity = quantitySignalSeverity(value, item.header);
          if (!severity) return;
          const identity = sheet.name + '|' + item.header + '|' + value;
          if (facts.seenMetrics.has(identity)) return;
          facts.seenMetrics.add(identity);
          facts.metrics.push({ sheet: sheet.name, header: item.header, value: value, severity: severity });
        });
      });
    });

    index.forEach(facts => {
      const distinctValues = new Map();
      facts.greenEntries.forEach(entry => {
        distinctValues.set(entry.value + '|' + normalize(entry.unit), entry);
      });
      facts.greenHollowStock = distinctValues.size === 1 ? facts.greenEntries[0].value : null;
      facts.greenHollowUnit = distinctValues.size === 1 ? facts.greenEntries[0].unit : 'workbook units';
      facts.greenHollowUnitExplicit = distinctValues.size === 1 && facts.greenEntries[0].unitExplicit;
      facts.greenHollowConflict = distinctValues.size > 1;
      delete facts.seenGreen;
      delete facts.seenSignals;
      delete facts.seenPastSignals;
      delete facts.seenMetrics;
      delete facts.seenDates;
    });
    return index;
  }

  function sourceFactsFor(index, customer, partNo) {
    return index.get(normalize(customer) + '|' + normalize(partNo)) || {
      greenHollowStock: null,
      greenHollowUnit: 'workbook units',
      greenHollowUnitExplicit: false,
      greenHollowConflict: false,
      greenEntries: [],
      signals: [],
      pastSignals: [],
      metrics: [],
      dates: []
    };
  }

  function buildBopRows(sheet) {
    if (!sheet) return [];
    const description = column(sheet, /part description|material description|raw material|^material$|^item description$/i);
    if (description < 0) return [];
    const code = column(sheet, /rm code|material code|^item code$/i);
    const available = column(sheet, /available|avl|closing stock|^closing$/i);
    const physical = column(sheet, /^physical$|physical stock/i);
    const gap = column(sheet, /^gap$|stock gap/i);
    const unit = column(sheet, /^uom$|^unit$/i);

    return sheet.rows.map(row => ({
      code: code >= 0 ? row[code] : '',
      description: row[description],
      available: available >= 0 ? number(row[available]) : null,
      physical: physical >= 0 ? number(row[physical]) : null,
      gap: gap >= 0 ? number(row[gap]) : null,
      unit: unit >= 0 ? row[unit] : ''
    })).filter(item => String(item.description == null ? '' : item.description).trim());
  }

  function bopMatches(part, bopRows) {
    if (!bopRows.length) return 'BOP sheet unavailable';
    const names = [part.innerMaterial, part.outerMaterial, part.yarnMaterial]
      .filter(Boolean)
      .map(value => ({ label: value, key: normalize(value) }));
    const matches = [];
    names.forEach(material => {
      const match = bopRows.find(item => normalize(item.description) === material.key);
      if (match) {
        const stockLabel = match.available == null
          ? 'book stock unavailable'
          : 'book stock ' + formatQty(match.available) + (match.unit ? ' ' + match.unit : '');
        const physicalLabel = match.physical == null
          ? ''
          : '; physical ' + formatQty(match.physical) + (match.unit ? ' ' + match.unit : '');
        matches.push(material.label + ': ' + stockLabel + physicalLabel);
      }
    });
    return matches.length ? matches.join('; ') : 'No exact material match in BOP';
  }

  function statusFor(part) {
    if (part.sourceMismatch) return 'Review data';
    if (part.schedule == null || part.completion == null) return 'Incomplete data';
    if (part.schedule === 0 && part.completion === 0) return 'No schedule';
    const outstanding = part.remaining > 0 || part.dispatchGap > 0;
    if (outstanding && (part.materialIssue || part.sourceCritical)) return 'Critical';
    if (part.remaining > 0 && part.daysCover != null && part.daysCover <= 3) return 'Critical';
    if (outstanding && part.greenHollowShortfall > 0 &&
      (part.greenHollowStock === 0 || (part.daysCover != null && part.daysCover <= 3))) return 'Critical';
    if (part.dispatchGap > 0) return 'At risk';
    if (part.greenHollowShortfall > 0) return 'At risk';
    if (part.explicitPlanIssue) return 'At risk';
    if (outstanding && part.sourceReview) return 'At risk';
    if (part.remaining > 0 && part.daysCover != null && part.daysCover <= 7) return 'At risk';
    if (part.remaining === 0 && part.schedule > 0) return 'Complete';
    if (part.dispatchGap === 0 && part.dispatchGapKnown) return 'On track';
    return 'Monitor';
  }

  function recommendationFor(part) {
    const plan = part.productionPlan;
    const planLabel = plan == null ? '' : ' Workbook plan: ' + formatQty(plan) + ' ' + part.unit + '.';
    if (part.status === 'Review data') {
      return 'Reconcile conflicting workbook source values before setting priorities.';
    }
    if (part.status === 'Critical') {
      const reason = part.shortageReason ? ' Resolve workbook shortage: ' + part.shortageReason + '.' : '';
      const greenAction = part.greenHollowShortfall > 0
        ? ' Green Hollow stock is short by ' + formatQty(part.greenHollowShortfall) + ' ' + part.greenHollowUnit + '.'
        : '';
      return 'Priority 1: verify material availability and release only a confirmed production plan.' +
        greenAction + reason + planLabel;
    }
    if (part.status === 'At risk') {
      const packing = part.packingBalance > 0
        ? ' Clear packing balance of ' + formatQty(part.packingBalance) + ' ' + part.unit + '.'
        : '';
      const greenAction = part.greenHollowShortfall > 0
        ? ' Green Hollow stock is below remaining production by ' + formatQty(part.greenHollowShortfall) + ' ' + part.greenHollowUnit + '.'
        : '';
      return 'Prioritize the remaining schedule against dispatch needs; confirm workbook due dates and capacity.' +
        greenAction + packing + planLabel;
    }
    if (part.status === 'Incomplete data') {
      return 'Check missing schedule or completion values in the source workbook before planning.';
    }
    if (part.status === 'No schedule') {
      return 'No scheduled quantity found; do not create a new production run from this row.';
    }
    if (part.status === 'Complete') {
      return 'Schedule is complete; verify dispatch and finished-goods records.';
    }
    if (part.status === 'On track') {
      return 'Maintain the current workbook plan and monitor finished-goods and packing balances.' + planLabel;
    }
    return 'Review current stock, dispatch needs, due dates, and capacity before changing the workbook plan.' + planLabel;
  }

  function statusClass(status) {
    if (status === 'Critical') return 'l';
    if (status === 'At risk' || status === 'Review data' || status === 'Incomplete data') return 'm';
    return '';
  }

  function renderBop(bopRows) {
    if (!bopRows.length) return '';
    const rows = bopRows.map(item => {
      const stock = item.available == null
        ? '—'
        : formatQty(item.available) + (item.unit ? ' ' + escapeHtml(item.unit) : '');
      const physical = item.physical == null
        ? '—'
        : formatQty(item.physical) + (item.unit ? ' ' + escapeHtml(item.unit) : '');
      const gap = item.gap == null
        ? '—'
        : formatQty(item.gap) + (item.unit ? ' ' + escapeHtml(item.unit) : '');
      const state = item.available == null
        ? 'Physical only / availability not confirmed'
        : 'Workbook availability field';
      return '<tr><td>' + escapeHtml(item.code || '—') + '</td><td>' +
        escapeHtml(item.description) + '</td><td>' + stock + '</td><td>' +
        physical + '</td><td>' + gap + '</td><td>' + state + '</td></tr>';
    }).join('');
    return '<details class="production-risk-bop"><summary>BOP raw-material inventory (' +
      bopRows.length + ' materials)</summary><p class="sm" style="margin:8px 0">BOP stock is shown separately: raw-material inventory is not added to part WIP, finished goods, or dispatch totals. Physical quantity and gap are not treated as free stock when the workbook has no closing/available balance.</p>' +
      '<div class="tw"><table><thead><tr><th>Material code</th><th>Material</th><th>Closing / available</th><th>Physical</th><th>Gap</th><th>Interpretation</th></tr></thead><tbody>' +
      rows + '</tbody></table></div></details>';
  }

  function greenHollowText(part) {
    if (part.greenHollowConflict) {
      return 'Conflicting values: ' + part.greenHollowEntries
        .map(entry => entry.sheet + ' ' + formatQty(entry.value) + ' ' + entry.unit).join('; ');
    }
    if (part.greenHollowStock == null) return '—';
    const sources = Array.from(new Set(part.greenHollowEntries.map(entry => entry.sheet)));
    return formatQty(part.greenHollowStock) + ' ' + part.greenHollowUnit +
      (sources.length ? ' (' + sources.join(', ') + ')' : '');
  }

  function sourceEvidenceText(part) {
    const signals = part.sourceSignals.map(item =>
      item.sheet + ' / ' + item.header + ': ' + item.value
    );
    const metrics = part.sourceMetrics.map(item =>
      item.sheet + ' / ' + item.header + ': ' + formatQty(item.value)
    );
    const dates = part.sourceDates.map(item =>
      item.sheet + ' / ' + item.header + ': ' + item.value
    );
    return signals.concat(metrics, dates).join('; ') || '—';
  }

  function searchablePartText(part, extra) {
    return [
      part.customer, part.partName, part.partNo, part.schedule, part.completion,
      part.remaining,
      part.status, part.shortageReason, part.recommendation,
      part.bopCheck, part.summaryWip, greenHollowText(part), sourceEvidenceText(part), extra
    ].join(' ').toLowerCase();
  }

  function renderPriorityParts(parts) {
    const priority = parts.filter(part =>
      part.status === 'Critical' || part.status === 'At risk' ||
      part.status === 'Review data' || part.status === 'Incomplete data'
    );
    const rank = { Critical: 0, 'At risk': 1, 'Review data': 2, 'Incomplete data': 3 };
    priority.sort((left, right) =>
      rank[left.status] - rank[right.status] ||
      (left.daysCover == null ? Infinity : left.daysCover) -
        (right.daysCover == null ? Infinity : right.daysCover) ||
      right.dispatchGap - left.dispatchGap
    );
    const criticalCount = priority.filter(part => part.status === 'Critical').length;
    const atRiskCount = priority.filter(part => part.status === 'At risk').length;
    const reviewCount = priority.length - criticalCount - atRiskCount;
    if (!priority.length) {
      return '<div class="card" style="margin:12px 0"><h3>Priority &amp; review parts</h3>' +
        '<div class="sm">No parts currently meet the workbook-based critical or at-risk rules.</div></div>';
    }
    const rows = priority.map(part => {
      const evidence = sourceEvidenceText(part);
      return '<tr data-production-risk-priority-row data-search="' +
        escapeHtml(searchablePartText(part, '')) + '">' +
        '<td>' + escapeHtml(part.customer || '—') + '</td>' +
        '<td>' + escapeHtml(part.partNo) + '<div class="sm">' + escapeHtml(part.partName || '') + '</div></td>' +
        '<td>' + formatQty(part.remaining) + ' ' + escapeHtml(part.unit) + '</td>' +
        '<td>' + escapeHtml(greenHollowText(part)) +
          (part.greenHollowShortfall > 0 ? '<div class="sm">Short by ' + formatQty(part.greenHollowShortfall) + ' ' + escapeHtml(part.greenHollowUnit) + '</div>' : '') + '</td>' +
        '<td>' + formatQty(part.daysCover) + '</td>' +
        '<td><span class="bd ' + statusClass(part.status) + '">' + escapeHtml(part.status) + '</span></td>' +
        '<td>' + escapeHtml(part.shortageReason || 'Workbook risk signal') + '</td>' +
        '<td>' + escapeHtml(evidence) + '</td>' +
        '<td>' + escapeHtml(part.recommendation) + '</td></tr>';
    }).join('');
    return '<div class="card" style="margin:12px 0"><h3>Priority &amp; review parts (' + criticalCount + ' critical, ' + atRiskCount + ' at risk, ' + reviewCount + ' review)</h3>' +
      '<div class="sm" style="margin:4px 0 10px">Every critical, at-risk, or source-data review part identified by deterministic workbook rules is listed here.</div>' +
      '<div class="tw"><table><thead><tr><th>Customer</th><th>Part No. / Name</th><th>Remaining</th><th>Green Hollow Stock</th><th>Days of cover</th><th>Risk status</th><th>Workbook reason</th><th>Other sheet evidence</th><th>Recommended action</th></tr></thead><tbody>' +
      rows + '</tbody></table></div></div>';
  }

  function renderCriticalParts(parts, sourceNames, workbookName) {
    const past = parts.filter(part => part.isPastCritical);
    const upcoming = parts.filter(part => part.isUpcomingCritical);
    const adherenceFor = part => part.schedule > 0 && part.completion != null
      ? part.completion / part.schedule * 100
      : null;
    const adherenceAscending = (left, right) => {
      const leftValue = adherenceFor(left);
      const rightValue = adherenceFor(right);
      if (leftValue == null) return rightValue == null ? 0 : 1;
      if (rightValue == null) return -1;
      return leftValue - rightValue;
    };
    past.sort(adherenceAscending);
    upcoming.sort(adherenceAscending);
    const criticalParts = past.concat(upcoming);
    const renderRows = (items, isPast) => items.map(part => {
      const basis = isPast
        ? part.pastCriticalReasons.join('; ')
        : [
          part.shortageReason,
          part.sourceSignals.filter(signal => signal.severity === 'critical')
            .map(signal => signal.sheet + ' / ' + signal.header + ': ' + signal.value).join('; '),
          part.sourceMetrics.filter(metric => metric.severity === 'critical')
            .map(metric => metric.sheet + ' / ' + metric.header + ': ' + formatQty(metric.value)).join('; '),
          part.daysCover != null && part.daysCover <= 3 ? 'Workbook days of cover: ' + formatQty(part.daysCover) : ''
        ].filter(Boolean).join('; ') || 'Workbook critical rule: open work with an urgent shortage/cover signal';
      const evidence = sourceEvidenceText(part);
      return '<tr data-critical-part data-search="' +
        escapeHtml(searchablePartText(part, basis + ' ' + evidence)) + '">' +
        '<td>' + escapeHtml(part.customer || '—') + '</td>' +
        '<td>' + escapeHtml(part.partNo) + '<div class="sm">' + escapeHtml(part.partName || '') + '</div></td>' +
        '<td>' + formatQty(part.schedule) + ' ' + escapeHtml(part.unit) + '</td>' +
        '<td>' + formatQty(part.completion) + ' ' + escapeHtml(part.unit) + '</td>' +
        '<td>' + (adherenceFor(part) == null ? '—' : formatQty(adherenceFor(part)) + '%') + '</td>' +
        '<td>' + formatQty(part.remaining) + ' ' + escapeHtml(part.unit) + '</td>' +
        '<td>' + escapeHtml(greenHollowText(part)) + '</td>' +
        '<td>' + formatQty(part.daysCover) + '</td>' +
        '<td>' + escapeHtml(basis) + '<div class="sm">' + escapeHtml(evidence) + '</div></td>' +
        '<td>' + escapeHtml(part.recommendation) + '</td></tr>';
    }).join('');
    const renderTable = (title, items, isPast, emptyMessage) =>
      '<div class="card critical-parts-list"><h3>' + title + ' (' + items.length + ')</h3>' +
      (items.length
        ? '<div class="tw"><table><thead><tr><th>Customer</th><th>Part No. / Name</th><th>Total Schedule</th><th>Total Completion</th><th>Adherence %</th><th>Remaining</th><th>Green Hollow Stock</th><th>Days of cover</th><th>Critical reason / workbook evidence</th><th>Planning action</th></tr></thead><tbody>' +
          renderRows(items, isPast) + '</tbody></table></div>'
        : '<div class="sm">' + emptyMessage + '</div>') + '</div>';

    return '<div class="critical-parts">' +
      '<div class="hero"><div><div class="eyebrow">Workbook criticality</div><h2>Critical Parts</h2>' +
      '<div class="heroM">' + escapeHtml(workbookName || 'Current workbook') +
      '<br>Sources: ' + escapeHtml(sourceNames || 'No matching production source sheets') + '</div></div>' +
      '<div class="heroR"><span class="chip">' + criticalParts.length + ' critical parts</span></div></div>' +
      '<div class="sm">This separate view shows only past-critical records and parts meeting the existing upcoming-critical rules. Analysis uses the currently uploaded workbook only; older uploads are not retained and no AI-generated analysis is used.</div>' +
      '<div class="grid g4" style="margin:12px 0">' +
      '<div class="card kpi"><div class="n">Past critical</div><div class="v">' + past.length + '</div><div class="n">Past-due, overdue, or workbook-marked resolved/completed critical records</div></div>' +
      '<div class="card kpi"><div class="n">Upcoming critical</div><div class="v">' + upcoming.length + '</div><div class="n">Open work meeting the deterministic critical rules</div></div></div>' +
      '<div class="row"><input type="search" data-critical-parts-search placeholder="Search customer, part number, reason, or evidence..." aria-label="Search critical parts" style="max-width:460px;width:100%">' +
      '<span class="sm" data-critical-parts-count>' + criticalParts.length + ' critical parts</span></div>' +
      renderTable('Past critical', past, true, 'No past-critical records were identified in this workbook.') +
      renderTable('Upcoming critical', upcoming, false, 'No parts currently meet the upcoming-critical rules.') +
      '<details class="card"><summary>How past and upcoming critical parts are identified</summary>' +
      '<p class="sm">Adherence = Total Completion ÷ Total Schedule × 100. Parts in each list are sorted from lowest adherence to highest. Past critical uses explicit past-due/overdue signals, due/delivery/required/commit dates earlier than today when work remains, and completed parts that still carry a workbook critical or shortage signal. Upcoming critical includes only open parts classified Critical by the existing rules: an unresolved workbook shortage with work remaining, or 3 or fewer workbook days of cover; a Green Hollow shortfall is Critical when stock is zero or cover is 3 days or less. At-risk and review-only parts are intentionally excluded. The 3/7-day thresholds do not create a dated forecast, and capacity, lead time, and material allocation are never invented.</p></details>' +
      '</div>';
  }

  const STAGE_OPERATIONS = [
    { key: 'extrusion', label: 'Extrusion', pattern: /\b(?:extrusion|extruder|ext)\b/i },
    { key: 'vulcanizer', label: 'Vulcanizer', pattern: /\b(?:vulcan\w*|vulc|vul|curing|cure)\b/i },
    { key: 'mixing', label: 'Mixing', pattern: /\bmixing\b/i },
    { key: 'moulding', label: 'Moulding', pattern: /\b(?:moulding|molding)\b/i },
    { key: 'braiding', label: 'Braiding', pattern: /\b(?:braiding|braid)\b/i },
    { key: 'knitting', label: 'Knitting', pattern: /\bknitting\b/i },
    { key: 'cutting', label: 'Cutting', pattern: /\bcutting\b/i },
    { key: 'assembly', label: 'Assembly', pattern: /\bassembly\b/i },
    { key: 'inspection', label: 'Inspection', pattern: /\binspection\b/i },
    { key: 'packing', label: 'Packing', pattern: /\bpacking\b/i },
    { key: 'winding', label: 'Winding', pattern: /\bwinding\b/i }
  ];
  const GENERIC_PRODUCTION = { key: 'production', label: 'Production' };
  const STAGE_QUANTITY = /\b(?:qty|quantity|production|prodn|produced|output|completion|completed|actual|count|total|ok|good|ft|feet|foot|mtr|meter|metre|pcs|pieces|nos)\b/i;
  const STAGE_GENERIC_QUANTITY = /\b(?:qty|quantity|production|prodn|produced|output|completion|completed|actual|count|total)\b/i;
  const GENERIC_PRODUCTION_QUANTITY = /\b(?:actual\s+production|production\s+(?:qty|quantity|output)|total\s+production|produced\s+(?:qty|quantity)|actual\s+output)\b/i;
  const STAGE_NOT_OUTPUT = /\b(?:schedule|scheduled|requirement|bal(?:ance)?|wip|stock|reject(?:ed|ion)?|scrap|weight|kg|value|rate|capacity|shift|days?|hours?|hrs?)\b|%/i;
  const STAGE_NOT_TARGET = /\b(?:value|amount|rate|price|cost)\b|[₹$€£]/i;
  const UNIT_COLUMN = /^(?:uom|unit|qty unit|quantity unit|unit of measure)$/i;
  const stageHeaders = sheet => Array.isArray(sheet.stageHeaders) ? sheet.stageHeaders : sheet.head;
  const stageTargetHeader = header => SCHEDULE_COLUMN.test(String(header || '')) &&
    !STAGE_NOT_TARGET.test(String(header || ''));

  function explicitUnit(header) {
    const text = String(header || '');
    if (/\b(?:feet|foot|ft)\b/i.test(text)) return 'ft';
    if (/\b(?:meters?|metres?|mtrs?)\b/i.test(text)) return 'm';
    if (/\b(?:pieces?|pcs|nos)\b/i.test(text)) return 'pcs';
    if (/\b(?:kg|kgs|kilograms?)\b/i.test(text)) return 'kg';
    return '';
  }

  function stageHeaderScore(header, explicitStage) {
    const text = String(header || '');
    return (explicitStage ? 8 : 0) +
      (/\btotal\b/i.test(text) ? 5 : 0) +
      (/\b(?:production|prodn|output|produced|completion|actual)\b/i.test(text) ? 5 : 0) +
      (/\b(?:ok|good)\b/i.test(text) ? 2 : 0) +
      (explicitUnit(text) ? 1 : 0);
  }

  function stageCandidates(sheet) {
    const headers = stageHeaders(sheet);
    const headerSheet = { head: headers };
    const keyCols = rowKeyCols(headerSheet);
    if (keyCols.part < 0) return null;
    const sheetOperation = STAGE_OPERATIONS.find(operation => operation.pattern.test(sheet.name));
    const unitIndex = headers.findIndex(header => UNIT_COLUMN.test(String(header || '').trim()));
    const partNameIndex = column(headerSheet, /^part name$|^product name$|^item description$|^description$/i);
    const hasNamedStage = headers.some(header =>
      STAGE_OPERATIONS.some(operation => operation.pattern.test(String(header || '')))
    );
    const stageCols = {};
    headers.forEach((header, index) => {
      if (!sheet.cols[index] || sheet.cols[index].t !== 'num') return;
      const label = String(header || '').trim();
      if (!label || STAGE_NOT_OUTPUT.test(label)) return;
      const namedOperation = STAGE_OPERATIONS.find(operation => operation.pattern.test(label));
      const operation = namedOperation ||
        (sheetOperation && STAGE_GENERIC_QUANTITY.test(label) ? sheetOperation :
          !sheetOperation && !hasNamedStage && GENERIC_PRODUCTION_QUANTITY.test(label)
            ? GENERIC_PRODUCTION : null);
      if (!operation || !(namedOperation ? STAGE_QUANTITY :
        operation === GENERIC_PRODUCTION ? GENERIC_PRODUCTION_QUANTITY : STAGE_GENERIC_QUANTITY).test(label)) return;
      const score = stageHeaderScore(label, !!namedOperation);
      if (!stageCols[operation.key] || score > stageCols[operation.key].score) {
        stageCols[operation.key] = { operation: operation, index: index, header: label, score: score };
      }
    });
    const stageCount = Object.keys(stageCols).length;
    if (!stageCount) return null;
    const hasSchedule = headers.some(stageTargetHeader);
    const score = stageCount * 20 +
      Object.keys(stageCols).reduce((total, key) => total + stageCols[key].score, 0) +
      (hasSchedule ? 3 : 0) +
      (partNameIndex >= 0 ? 2 : 0);
    return {
      sheet: sheet,
      keyCols: keyCols,
      unitIndex: unitIndex,
      partNameIndex: partNameIndex,
      stageCols: stageCols,
      score: score
    };
  }

  function amountForRow(row, field, source) {
    const value = number(row[field.index]);
    if (value == null) return null;
    const headerUnit = explicitUnit(field.header);
    const rowUnit = source.unitIndex >= 0 && row[source.unitIndex] != null
      ? String(row[source.unitIndex]).trim()
      : '';
    const unit = headerUnit || rowUnit || 'workbook units';
    const header = String(field.header || '');
    return {
      value: value,
      unit: unit,
      unitSource: headerUnit ? 'header' : rowUnit ? 'row' : 'unknown',
      measureKind: headerUnit || rowUnit
        ? normalize(unit)
        : SCHEDULE_COLUMN.test(header) || COMPLETION_COLUMN.test(header)
          || STAGE_QUANTITY.test(header) ? 'production-quantity'
          : /\b(?:qty|quantity|pcs|pieces|nos|count)\b/i.test(header) ? 'quantity' : '',
      source: source.sheet.name
    };
  }

  function addStageAmount(target, key, amount) {
    if (!target[key]) target[key] = new Map();
    const unitKey = normalize(amount.unit) || 'workbookunits';
    const current = target[key].get(unitKey);
    if (current) current.value += amount.value;
    else target[key].set(unitKey, {
      value: amount.value,
      unit: amount.unit,
      unitSource: amount.unitSource,
      measureKind: amount.measureKind,
      source: amount.source
    });
  }

  function comparableAmounts(left, right) {
    if (!left || !right || normalize(left.unit) !== normalize(right.unit)) return false;
    if (left.unitSource !== 'unknown' && right.unitSource !== 'unknown') return true;
    return !!left.measureKind && left.measureKind === right.measureKind;
  }

  function oneAmount(values) {
    if (!values || values.size !== 1) return null;
    return values.values().next().value;
  }

  function amountLabel(values) {
    if (!values || !values.size) return '—';
    return Array.from(values.values()).map(amount =>
      formatQty(amount.value) + ' ' + escapeHtml(amount.unit)
    ).join(' / ');
  }

  function analyzeStages(sheets) {
    const candidates = (sheets || []).map(stageCandidates).filter(Boolean);
    if (!candidates.length) return { stages: [], parts: [], sources: [] };
    const summary = findSummary(sheets || []);
    const hasScheduleCompletion = !!summary;
    candidates.sort((left, right) => right.score - left.score);
    const pairedSource = candidates.find(source => Object.keys(source.stageCols).length > 1);
    const selected = {};
    if (pairedSource) {
      Object.keys(pairedSource.stageCols).forEach(key => { selected[key] = pairedSource; });
    }
    candidates.forEach(source => {
      Object.keys(source.stageCols).forEach(key => {
        if (!selected[key]) selected[key] = source;
      });
    });
    if (hasScheduleCompletion) delete selected[GENERIC_PRODUCTION.key];

    const operations = STAGE_OPERATIONS.concat(GENERIC_PRODUCTION)
      .filter(operation => selected[operation.key]);
    if (!operations.length) return { stages: [], parts: [], sources: [] };
    const parts = new Map();
    const ensurePart = (source, row, key) => {
      let part = parts.get(key);
      if (!part) {
        part = {
          customer: source.keyCols.customer >= 0 ? row[source.keyCols.customer] : '',
          partNo: row[source.keyCols.part],
          partName: source.partNameIndex >= 0 ? row[source.partNameIndex] : '',
          stages: {},
          target: null,
          shortageReasons: []
        };
        parts.set(key, part);
      } else if (!part.partName && source.partNameIndex >= 0) {
        part.partName = row[source.partNameIndex];
      }
      return part;
    };

    Object.keys(selected).forEach(key => {
      const source = selected[key];
      const field = source.stageCols[key];
      source.sheet.rows.forEach(row => {
        const partKey = keyFor(row, source.keyCols.customer, source.keyCols.part);
        if (!partKey) return;
        const amount = amountForRow(row, field, source);
        if (!amount) return;
        const part = ensurePart(source, row, partKey);
        if (!part.stages[key]) part.stages[key] = new Map();
        addStageAmount(part.stages, key, amount);
      });
    });

    const targetSource = pairedSource && stageHeaders(pairedSource.sheet).some(stageTargetHeader)
      ? pairedSource : candidates.find(source =>
      stageHeaders(source.sheet).some(stageTargetHeader)
    );
    if (targetSource) {
      const targetIndex = stageHeaders(targetSource.sheet).findIndex(stageTargetHeader);
      if (targetIndex >= 0 && targetSource.sheet.cols[targetIndex] &&
        targetSource.sheet.cols[targetIndex].t === 'num') {
        const field = { index: targetIndex, header: stageHeaders(targetSource.sheet)[targetIndex] };
        targetSource.sheet.rows.forEach(row => {
          const partKey = keyFor(row, targetSource.keyCols.customer, targetSource.keyCols.part);
          if (!partKey) return;
          const amount = amountForRow(row, field, targetSource);
          if (!amount) return;
          const part = ensurePart(targetSource, row, partKey);
          if (!part.target) part.target = new Map();
          addStageAmount(part, 'target', amount);
        });
      }
    }

    const signalIndex = buildSourceSignalIndex(sheets || []);
    if (summary) {
      const summarySource = {
        sheet: summary,
        keyCols: rowKeyCols(summary),
        partNameIndex: column(summary, /^part name$|^product name$|^item description$|^description$/i),
        unitIndex: summary.head.findIndex(header => UNIT_COLUMN.test(String(header || '').trim()))
      };
      const scheduleIndex = column(summary, SCHEDULE_COLUMN);
      const completionIndex = column(summary, COMPLETION_COLUMN);
      const daysIndex = column(summary, /days? (?:to|of) cover/i);
      const reasonIndex = column(summary, /reason of shortage|reson of shortage|critical reason/i);
      summary.rows.forEach(row => {
        const key = keyFor(row, summarySource.keyCols.customer, summarySource.keyCols.part);
        if (!key) return;
        const part = ensurePart(summarySource, row, key);
        [
          { key: 'schedule', index: scheduleIndex },
          { key: 'completion', index: completionIndex }
        ].forEach(item => {
          if (item.index < 0 || !summary.cols[item.index] || summary.cols[item.index].t !== 'num') return;
          const amount = amountForRow(row, {
            index: item.index,
            header: summary.head[item.index]
          }, summarySource);
          if (!amount) return;
          if (!part[item.key]) part[item.key] = new Map();
          addStageAmount(part, item.key, amount);
        });
        if (daysIndex >= 0 && part.daysCover == null) {
          part.daysCover = number(row[daysIndex]);
        }
        if (reasonIndex >= 0) {
          const reason = String(row[reasonIndex] == null ? '' : row[reasonIndex]).trim();
          if (reason && !part.shortageReasons.includes(reason)) part.shortageReasons.push(reason);
        }
      });
    }
    const unitBasisSheet = summary || (targetSource && targetSource.sheet);
    const stageUnits = Object.keys(selected).map(key => ({
      source: selected[key],
      field: selected[key].stageCols[key],
      unit: explicitUnit(selected[key].stageCols[key].header)
    }));
    let unitInference = null;
    const stageUnitsOnBasisSheet = stageUnits.filter(stage =>
      stage.source.sheet === unitBasisSheet && stage.unit
    );
    const distinctBasisUnits = Array.from(new Set(
      stageUnitsOnBasisSheet.map(stage => normalize(stage.unit))
    ));
    const hasUnknownSchedule = Array.from(parts.values()).some(part =>
      ['schedule', 'target'].some(key => part[key] &&
        Array.from(part[key].values()).some(amount => amount.unitSource === 'unknown')
      )
    );
    if (unitBasisSheet && hasUnknownSchedule && distinctBasisUnits.length === 1) {
      unitInference = {
        unit: stageUnitsOnBasisSheet[0].unit,
        sheet: unitBasisSheet.name
      };
    }
    (sheets || []).forEach(sheet => {
      const daysIndex = column(sheet, /days? (?:to|of) cover/i);
      if (daysIndex < 0) return;
      const keyCols = rowKeyCols(sheet);
      sheet.rows.forEach(row => {
        const part = parts.get(keyFor(row, keyCols.customer, keyCols.part));
        if (!part || part.daysCover != null) return;
        part.daysCover = number(row[daysIndex]);
      });
    });
    parts.forEach(part => {
      const facts = sourceFactsFor(signalIndex, part.customer, part.partNo);
      part.sourceSignals = facts.signals;
      part.sourceMetrics = facts.metrics;
      part.sourceDates = facts.dates;
    });

    return {
      stages: operations.map(operation => ({
        key: operation.key,
        label: operation.label,
        header: selected[operation.key].stageCols[operation.key].header,
        sheet: selected[operation.key].sheet.name
      })),
      parts: Array.from(parts.values()),
      unitInference: unitInference,
      sources: Array.from(new Set(Object.keys(selected).map(key =>
        selected[key].sheet.name
      ).concat(summary ? summary.name : [])))
    };
  }

  function renderStages(sheets, workbookName) {
    const analysis = analyzeStages(sheets);
    if (!analysis.stages.length || !analysis.parts.length) return '';
    const partNumberLabel = count => count === 1 ? 'part number' : 'part numbers';
    const scheduleFor = part => part.schedule && part.schedule.size ? part.schedule : part.target;
    const adherenceFor = part => {
      const schedule = oneAmount(scheduleFor(part));
      const completion = oneAmount(part.completion);
      return schedule && schedule.value > 0 && completion &&
        comparableAmounts(schedule, completion)
        ? completion.value / schedule.value * 100
        : null;
    };
    const sortedParts = analysis.parts.map((part, index) => ({
      part: part,
      index: index,
      adherence: adherenceFor(part)
    })).sort((left, right) => {
      if (left.adherence == null) return right.adherence == null ? left.index - right.index : 1;
      if (right.adherence == null) return -1;
      return left.adherence - right.adherence || left.index - right.index;
    });
    const extrusion = analysis.stages.find(stage => stage.key === 'extrusion');
    const vulcanizer = analysis.stages.find(stage => stage.key === 'vulcanizer');
    const aggregatePartAmounts = selectAmounts => {
      const byUnit = new Map();
      analysis.parts.forEach(part => {
        const values = selectAmounts(part);
        if (!values) return;
        values.forEach(amount => {
          const key = normalize(amount.unit) || 'workbookunits';
          const current = byUnit.get(key);
          if (current) current.value += amount.value;
          else byUnit.set(key, { value: amount.value, unit: amount.unit });
        });
      });
      return byUnit;
    };
    const scheduleTotals = aggregatePartAmounts(scheduleFor);
    const completionTotals = aggregatePartAmounts(part => part.completion);
    const progressByUnit = new Map();
    let progressComparedCount = 0;
    let behindScheduleCount = 0;
    analysis.parts.forEach(part => {
      const schedule = oneAmount(scheduleFor(part));
      const completion = oneAmount(part.completion);
      if (!schedule || !completion || !comparableAmounts(schedule, completion)) return;
      const unitKey = normalize(schedule.unit) || 'workbookunits';
      const progress = progressByUnit.get(unitKey) || {
        schedule: 0,
        completion: 0,
        remaining: 0,
        unit: schedule.unit
      };
      progress.schedule += schedule.value;
      progress.completion += completion.value;
      progress.remaining += Math.max(schedule.value - completion.value, 0);
      progressByUnit.set(unitKey, progress);
      progressComparedCount += 1;
      if (completion.value < schedule.value) behindScheduleCount += 1;
    });
    const remainingByUnit = new Map();
    progressByUnit.forEach((progress, unitKey) => {
      remainingByUnit.set(unitKey, { value: progress.remaining, unit: progress.unit });
    });
    const adherenceLabel = progressByUnit.size
      ? Array.from(progressByUnit.values()).map(progress =>
        (progress.schedule > 0
          ? formatQty(progress.completion / progress.schedule * 100) + '%'
          : '—') + ' (' + escapeHtml(progress.unit) + ')'
      ).join(' / ')
      : 'Not comparable';
    const schedulePartCount = analysis.parts.filter(part => {
      const schedule = scheduleFor(part);
      return schedule && schedule.size;
    }).length;
    const overviewCards =
      '<div class="card kpi"><div class="n">Total Schedule</div><div class="v">' +
      (scheduleTotals.size ? amountLabel(scheduleTotals) : 'Not provided') +
      '</div><div class="n">' + schedulePartCount + ' scheduled ' +
      partNumberLabel(schedulePartCount) + '</div></div>' +
      '<div class="card kpi"><div class="n">Schedule achieved · actual completion</div><div class="v">' +
      adherenceLabel + '</div><div class="sm">Actual completion: ' +
      (completionTotals.size ? amountLabel(completionTotals) : 'Not provided') +
      '</div><div class="sm">Schedule remaining / shortfall: ' +
      (progressByUnit.size ? amountLabel(remainingByUnit) : 'Not comparable') +
      '</div><div class="n">' + progressComparedCount + ' comparable · ' +
      Math.max(schedulePartCount - progressComparedCount, 0) + ' not comparable · ' +
      behindScheduleCount + ' ' + partNumberLabel(behindScheduleCount) +
      ' below schedule</div></div>';
    const stageNeedForPart = (stage, part) => {
      const schedule = oneAmount(scheduleFor(part));
      const actual = oneAmount(part.stages[stage.key]);
      if (!schedule || !actual) return null;
      let target = schedule;
      if (!comparableAmounts(actual, target)) {
        const canInferTargetUnit = target.unitSource === 'unknown' &&
          actual.unitSource !== 'unknown' &&
          analysis.unitInference &&
          stage.sheet === analysis.unitInference.sheet &&
          normalize(actual.unit) === normalize(analysis.unitInference.unit);
        if (!canInferTargetUnit) return null;
        target = {
          ...target,
          unit: actual.unit,
          unitSource: 'inferred',
          measureKind: normalize(actual.unit)
        };
      }
      return {
        value: Math.max(target.value - actual.value, 0),
        unit: target.unit
      };
    };
    const stageRequirements = new Map();
    analysis.stages.forEach(stage => {
      const byUnit = new Map();
      let comparableCount = 0;
      let belowCount = 0;
      analysis.parts.forEach(part => {
        const need = stageNeedForPart(stage, part);
        if (!need) return;
        const unitKey = normalize(need.unit) || 'workbookunits';
        const current = byUnit.get(unitKey);
        if (current) current.value += need.value;
        else byUnit.set(unitKey, { value: need.value, unit: need.unit });
        comparableCount += 1;
        if (need.value > 0) belowCount += 1;
      });
      stageRequirements.set(stage.key, {
        amounts: byUnit,
        comparableCount: comparableCount,
        belowCount: belowCount
      });
    });
    const totalByStage = stage => amountLabel(
      aggregatePartAmounts(part => part.stages[stage.key])
    );
    const stageCards = analysis.stages.map(stage => {
      const partCount = analysis.parts.filter(part => {
        const values = part.stages[stage.key];
        return values && Array.from(values.values()).some(amount => amount.value > 0);
      }).length;
      const requirement = stageRequirements.get(stage.key);
      const label = stage.key === 'extrusion' ? 'Extrusion needed to meet schedule' :
        stage.key === 'vulcanizer' ? 'Vulcanizer curing needed to meet schedule' :
          stage.label + ' needed to meet schedule';
      return '<div class="card kpi"><div class="n">' + escapeHtml(label) + '</div><div class="v">' +
        (requirement.amounts.size ? amountLabel(requirement.amounts) : 'Not comparable') +
        '</div><div class="sm">Recorded output: ' + totalByStage(stage) + '</div><div class="sm">' +
        partCount + ' ' + partNumberLabel(partCount) + ' with output · ' +
        requirement.belowCount + ' below schedule</div><div class="n">' +
        requirement.comparableCount + ' ' + partNumberLabel(requirement.comparableCount) +
        ' comparable · ' + Math.max(schedulePartCount - requirement.comparableCount, 0) +
        ' not comparable</div></div>';
    }).join('');
    const unitNote = analysis.unitInference
      ? 'Unlabeled schedule targets for stages on ' + analysis.unitInference.sheet +
        ' use the common explicit unit ' + analysis.unitInference.unit +
        ' from that sheet (inferred; verify in the workbook). Unlabeled production quantities use workbook units.'
      : 'Unlabeled production quantities use workbook units. Explicit unit conflicts are not compared.';
    const stageNeedText = (stage, part) => {
      const need = stageNeedForPart(stage, part);
      return need ? formatQty(need.value) + ' ' + escapeHtml(need.unit) : '—';
    };
    const otherStages = analysis.stages.filter(stage =>
      stage.key !== 'extrusion' && stage.key !== 'vulcanizer'
    );
    const rows = sortedParts.map(({ part }) => {
      const schedule = scheduleFor(part);
      const scheduleAmount = oneAmount(schedule);
      const completionAmount = oneAmount(part.completion);
      const scheduleText = schedule ? amountLabel(schedule) : '—';
      const completionText = part.completion ? amountLabel(part.completion) : '—';
      const comparableSchedule = scheduleAmount && completionAmount &&
        comparableAmounts(scheduleAmount, completionAmount);
      const adherenceValue = adherenceFor(part);
      const remaining = comparableSchedule
        ? formatQty(Math.max(scheduleAmount.value - completionAmount.value, 0)) +
          ' ' + escapeHtml(scheduleAmount.unit)
        : '—';
      const adherence = adherenceValue != null
        ? formatQty(adherenceValue) + '%'
        : '—';
      const extAmount = extrusion ? oneAmount(part.stages[extrusion.key]) : null;
      const vulAmount = vulcanizer ? oneAmount(part.stages[vulcanizer.key]) : null;
      let stageGap = '—';
      if (extAmount && vulAmount && comparableAmounts(extAmount, vulAmount)) {
        const difference = Math.abs(extAmount.value - vulAmount.value);
        stageGap = difference === 0 ? 'In line' :
          (extAmount.value > vulAmount.value ? 'Extrusion ahead by ' : 'Vulcanizer ahead by ') +
          formatQty(difference) + ' ' + escapeHtml(extAmount.unit);
      }
      const otherShortfalls = otherStages.map(stage => {
        const need = stageNeedForPart(stage, part);
        return need && need.value > 0
          ? stage.label + ': ' + formatQty(need.value) + ' ' + escapeHtml(need.unit)
          : '';
      }).filter(Boolean).join('; ') || '—';
      const extrusionNeed = extrusion ? stageNeedText(extrusion, part) : '';
      const vulcanizerNeed = vulcanizer ? stageNeedText(vulcanizer, part) : '';
      const summaryReasonKeys = new Set((part.shortageReasons || []).map(normalize));
      const evidenceSignals = (part.sourceSignals || []).filter(signal =>
        !summaryReasonKeys.has(normalize(signal.value))
      );
      const reasonItems = (part.shortageReasons || []).slice();
      if (part.daysCover != null && part.daysCover <= 3) {
        reasonItems.push('Workbook days of cover: ' + formatQty(part.daysCover));
      }
      const reason = Array.from(new Set(reasonItems)).join('; ') || 'No explicit critical signal identified';
      const evidence = sourceEvidenceText({
        sourceSignals: evidenceSignals,
        sourceMetrics: part.sourceMetrics || [],
        sourceDates: part.sourceDates || []
      });
      const searchText = [
        part.customer, part.partNo, part.partName, scheduleText, completionText,
        adherence, remaining, part.daysCover, extrusionNeed, vulcanizerNeed,
        otherShortfalls, reason, evidence,
        ...analysis.stages.map(stage => amountLabel(part.stages[stage.key]))
      ].join(' ');
      return '<tr data-production-stage-row data-search="' + escapeHtml(searchText) +
        '"><td>' + escapeHtml(part.customer || '—') + '</td><td>' +
        escapeHtml(part.partNo) + '<div class="sm">' + escapeHtml(part.partName || '') + '</div></td>' +
        '<td>' + scheduleText + '</td><td>' + completionText + '</td><td>' + adherence +
        '</td><td>' + remaining + '</td><td>' +
        (part.daysCover == null ? '—' : formatQty(part.daysCover) + ' days') + '</td>' +
        analysis.stages.map(stage => '<td>' + amountLabel(part.stages[stage.key]) + '</td>').join('') +
        (extrusion ? '<td>' + extrusionNeed + '</td>' : '') +
        (vulcanizer ? '<td>' + vulcanizerNeed + '</td>' : '') +
        (extrusion && vulcanizer ? '<td>' + stageGap + '</td>' : '') +
        (otherStages.length ? '<td>' + otherShortfalls + '</td>' : '') +
        '<td>' + escapeHtml(reason) +
        (evidence === '—' ? '' : '<div class="sm">' + escapeHtml(evidence) + '</div>') +
        '</td></tr>';
    }).join('');
    const headers = analysis.stages.map(stage => '<th>' + escapeHtml(stage.label + ' · ' + stage.header) + '</th>').join('');
    const needHeaders = (extrusion ? '<th>Extrusion remaining to schedule</th>' : '') +
      (vulcanizer ? '<th>Vulcanizer remaining to schedule</th>' : '');
    return '<section class="production-stages">' +
      '<div class="card"><div class="eyebrow">Workbook-based stage tracking</div><h2>Production Stages</h2>' +
      '<div class="sm">' + escapeHtml(workbookName || 'Current workbook') + ' · source sheets: ' +
      escapeHtml(analysis.sources.join(', ')) + '</div></div>' +
      '<div class="grid g4" style="margin:12px 0">' + overviewCards + stageCards + '</div>' +
      '<div class="sm">' + escapeHtml(unitNote) +
      ' Schedule adherence uses the schedule and completion fields from the same summary basis. Missing stage quantities are not assumed to be zero; stage output totals keep different units separate.</div>' +
      '<div class="sm">Parts are sorted by adherence from lowest to highest; missing or incomparable adherence values appear last.</div>' +
      '<div class="row" style="margin:10px 0"><input type="search" data-production-stages-search placeholder="Search customer, part, stage output, reason, or evidence..." aria-label="Search production stages" style="max-width:460px;width:100%">' +
      '<span class="sm" data-production-stages-count>' + analysis.parts.length + ' parts</span></div>' +
      '<div class="tw"><table><thead><tr><th>Customer</th><th>Part No. / Name</th><th>Total Schedule</th><th>Total Completion</th><th>Adherence %</th><th>Remaining</th><th>Days of cover</th>' +
      headers + needHeaders + (extrusion && vulcanizer ? '<th>Stage difference (direction shown)</th>' : '') +
      (otherStages.length ? '<th>Other stage shortfall</th>' : '') +
      '<th>Critical reason / workbook evidence</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<div class="sm" style="margin:8px 0">Adherence = compatible actual completion ÷ schedule. Stage remaining = max(schedule − stage output, 0), shown only when both quantities and units match. Days of cover and reason/evidence appear only when present in the workbook.</div>' +
      '<details class="card"><summary>How stage differences are calculated</summary><p class="sm">Rows are matched by customer and part number. When a sheet contains multiple stage columns, its part-level figures are preferred so separate reports are not added together twice. Extrusion remaining and Vulcanizer remaining compare each stage output with the schedule; missing stage values are not treated as zero. Stage difference compares Extrusion with Vulcanizer only when both values and units are available. These comparisons are omitted when units differ or are not sufficiently identified. No capacity, cycle time, yield, or production target is invented.</p></details>' +
      '</section>';
  }

  function render(sheets, criticalOnly, workbookName) {
    if (!Array.isArray(sheets) || !sheets.length) return '';
    const summary = findSummary(sheets);
    if (!summary) return '';

    const summaryCols = rowKeyCols(summary);
    const scheduleCol = column(summary, SCHEDULE_COLUMN);
    const completionCol = column(summary, COMPLETION_COLUMN);
    const balanceCol = column(summary, /^balance$/i);
    const summaryFgCol = column(summary, /avail.*(?:fg|finished goods)|available.*fg|closing stock fg|fg.*(?:stock|available)/i);
    const summaryWipCols = summary.head.map((header, index) => ({ header: header, index: index }))
      .filter(item => /wip|work in process/i.test(String(item.header || '')) &&
        !/wt|kg|value/i.test(String(item.header || '')));
    const daysCol = column(summary, /days to cover/i);
    const reasonCol = column(summary, /reason of shortage|reson of shortage/i);
    const customerCol = column(summary, /^(customer name|customers|customer)$/i);
    const partCol = column(summary, PART_COLUMN);
    const partNameCol = column(summary, /^part name$/i);
    const unitCol = column(summary, /^(uom|unit|unit of measure)$/i);
    const todayPlanCol = column(summary, /^today plan$/i);
    const innerMaterialCol = column(summary, /^inner compound$/i);
    const outerMaterialCol = column(summary, /^outer compound$/i);
    const yarnMaterialCol = column(summary, /^yarn name$/i);

    const dispatchSheet = findRelatedSheet(sheets, /dispatch|despatch/i, [PART_COLUMN], [/balance|av fg|available.*fg|dispatch|despatch/i]);
    const productionSheet = findRelatedSheet(sheets, /working production|production|manufactur/i, [PART_COLUMN], [/need to production|production plan|actual production|production wip/i]);
    const packingSheet = findRelatedSheet(sheets, /packing/i, [PART_COLUMN], [/packing|packed/i]);
    const clSheet = findRelatedSheet(sheets, /cl\.?\s*wip/i, [PART_COLUMN], [/green tube|cured tube|secondary|inspection/i]);
    const bopDescription = /part description|material description|raw material|^material$|^item description$/i;
    const bopSheet = findRelatedSheet(sheets, /bop/i, [bopDescription], [/closing|available|physical|stock/i]);

    const dispatchIndex = buildSupportIndex(
      dispatchSheet,
      sheet => [
        numericField(sheet, 'balance', /^balance$/i),
        numericField(sheet, 'availableFg', /^av fg$|available.*fg/i),
        numericField(sheet, 'availableWip', /^av wip$|available.*wip/i)
      ],
      sheet => []
    );
    const productionIndex = buildSupportIndex(
      productionSheet,
      sheet => [
        numericField(sheet, 'productionPlan', /need to production|production plan/i),
        numericField(sheet, 'productionWip', /^av wip$|available.*wip/i)
      ],
      sheet => []
    );
    const productionPlanCol = productionSheet
      ? column(productionSheet, /need to production|production plan/i)
      : -1;
    const useProductionPlan = productionPlanCol >= 0;
    const planSourceLabel = useProductionPlan
      ? productionSheet.head[productionPlanCol]
      : todayPlanCol >= 0 ? summary.head[todayPlanCol] : 'Workbook plan';
    const packingIndex = buildSupportIndex(
      packingSheet,
      sheet => [
        numericField(sheet, 'packingBalance', /total bal sch for packing|balance.*packing/i),
        numericField(sheet, 'packingWip', /^wip qty$/i),
        numericField(sheet, 'packingCompletion', /total completion qty/i)
      ],
      sheet => []
    );

    const clStageIndexes = clSheet ? rowKeyCols(clSheet) : null;
    const clStages = clSheet
      ? clSheet.head.map((header, index) => ({ header: header, index: index }))
        .filter(item => /green tube|cured tube|secondary|inspection|packing|roof|rejection/i.test(item.header) &&
          !/wt|kg|total/i.test(item.header))
      : [];
    const clIndex = new Map();
    if (clSheet && clStageIndexes.part >= 0) {
      clSheet.rows.forEach(row => {
        const key = keyFor(row, clStageIndexes.customer, clStageIndexes.part);
        if (!key) return;
        const stages = clIndex.get(key) || {};
        clStages.forEach(stage => addNumeric(stages, stage.header, row[stage.index]));
        clIndex.set(key, stages);
      });
    }

    const bopRows = buildBopRows(bopSheet);
    const sourceSignalIndex = buildSourceSignalIndex(sheets);
    const parts = [];
    summary.rows.forEach(row => {
      const partNo = row[partCol];
      if (partNo == null || String(partNo).trim() === '') return;
      const customer = customerCol >= 0 ? row[customerCol] : '';
      const schedule = number(row[scheduleCol]);
      const completion = number(row[completionCol]);
      const dispatch = lookup(dispatchIndex, customer, partNo);
      const production = lookup(productionIndex, customer, partNo);
      const packing = lookup(packingIndex, customer, partNo);
      const dispatchBalance = dispatch && dispatch.balance != null ? dispatch.balance : null;
      const availableFg = dispatch && dispatch.availableFg != null
        ? dispatch.availableFg
        : summaryFgCol >= 0 ? number(row[summaryFgCol]) : null;
      const dispatchGapKnown = dispatchBalance != null && availableFg != null;
      const dispatchGap = dispatchGapKnown ? Math.max(dispatchBalance - availableFg, 0) :
        (number(row[balanceCol]) == null ? null : Math.max(number(row[balanceCol]), 0));
      const summaryBalance = number(row[balanceCol]);
      const calculatedDispatchGap = dispatchGapKnown ? Math.max(dispatchBalance - availableFg, 0) : null;
      const sourceFacts = sourceFactsFor(sourceSignalIndex, customer, partNo);
      const greenHollowStock = sourceFacts.greenHollowStock;
      const remaining = schedule == null || completion == null ? null : Math.max(schedule - completion, 0);
      const partUnitExplicit = unitCol >= 0 && row[unitCol] != null && String(row[unitCol]).trim() !== '';
      const greenHollowComparable = (partUnitExplicit && sourceFacts.greenHollowUnitExplicit &&
        normalize(row[unitCol]) === normalize(sourceFacts.greenHollowUnit)) ||
        (!partUnitExplicit && !sourceFacts.greenHollowUnitExplicit);
      const greenHollowShortfall = greenHollowStock == null || remaining == null || !greenHollowComparable
        ? 0
        : Math.max(remaining - greenHollowStock, 0);
      const sourceMismatch = sourceFacts.greenHollowConflict ||
        (summaryBalance != null && calculatedDispatchGap != null &&
          Math.abs(summaryBalance - calculatedDispatchGap) > Math.max(1, Math.abs(summaryBalance) * 0.01));
      const reason = reasonCol >= 0 ? String(row[reasonCol] == null ? '' : row[reasonCol]).trim() : '';
      const summaryWip = summaryWipCols.map(item => {
        const value = number(row[item.index]);
        return value == null ? '' : String(item.header) + ': ' + formatQty(value);
      }).filter(Boolean).join('; ');
      const part = {
        customer: customer,
        partName: partNameCol >= 0 ? row[partNameCol] : '',
        partNo: partNo,
        schedule: schedule,
        completion: completion,
        remaining: remaining,
        greenHollowStock: greenHollowStock,
        greenHollowUnit: sourceFacts.greenHollowUnit,
        greenHollowUnitExplicit: sourceFacts.greenHollowUnitExplicit,
        greenHollowComparable: greenHollowComparable,
        greenHollowConflict: sourceFacts.greenHollowConflict,
        greenHollowEntries: sourceFacts.greenEntries,
        greenHollowShortfall: greenHollowShortfall,
        daysCover: daysCol >= 0 ? number(row[daysCol]) : null,
        unit: unitCol >= 0 && row[unitCol] ? row[unitCol] : 'pcs',
        shortageReason: reason,
        materialIssue: /(?:\bn\/a\b|\bshort(?:age)?\b|\bunavailable\b|\bnot available\b|\bno stock\b|\bmissing\b)/i.test(reason),
        explicitPlanIssue: /\bnot in plan\b|\bunplanned\b/i.test(reason),
        sourceMismatch: sourceMismatch,
        sourceSignals: sourceFacts.signals,
        sourceMetrics: sourceFacts.metrics,
        sourceDates: sourceFacts.dates,
        sourceCritical: sourceFacts.signals.some(signal => signal.severity === 'critical') ||
          sourceFacts.metrics.some(metric => metric.severity === 'critical'),
        sourceReview: sourceFacts.signals.some(signal => signal.severity === 'review') ||
          sourceFacts.metrics.some(metric => metric.severity === 'review'),
        dispatchBalance: dispatchBalance,
        availableFg: availableFg,
        availableWip: dispatch && dispatch.availableWip != null ? dispatch.availableWip : null,
        dispatchGap: dispatchGap == null ? 0 : dispatchGap,
        dispatchGapKnown: dispatchGapKnown || summaryBalance != null,
        summaryWip: summaryWip,
        productionPlan: useProductionPlan
          ? (production && production.productionPlan != null ? production.productionPlan : null)
          : (todayPlanCol >= 0 ? number(row[todayPlanCol]) : null),
        productionWip: production && production.productionWip != null ? production.productionWip : null,
        packingBalance: packing && packing.packingBalance != null ? packing.packingBalance : 0,
        packingWip: packing && packing.packingWip != null ? packing.packingWip : null,
        packingCompletion: packing && packing.packingCompletion != null ? packing.packingCompletion : null,
        clStages: clIndex.get(keyFor(row, summaryCols.customer, summaryCols.part)) || {},
        innerMaterial: innerMaterialCol >= 0 ? String(row[innerMaterialCol] || '').trim() : '',
        outerMaterial: outerMaterialCol >= 0 ? String(row[outerMaterialCol] || '').trim() : '',
        yarnMaterial: yarnMaterialCol >= 0 ? String(row[yarnMaterialCol] || '').trim() : ''
      };
      part.bopCheck = bopMatches(part, bopRows);
      part.status = statusFor(part);
      part.recommendation = recommendationFor(part);
      const pastReasons = sourceFacts.pastSignals.map(signal =>
        signal.sheet + ' / ' + signal.header + ': ' + signal.value
      );
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const hasOutstandingWork = (part.remaining != null && part.remaining > 0) || part.dispatchGap > 0;
      sourceFacts.dates.forEach(dateFact => {
        const dueDateHeader = /due date|delivery date|required date|commit date/i.test(dateFact.header);
        if (dueDateHeader && dateFact.date && dateFact.date < today && hasOutstandingWork) {
          pastReasons.push(dateFact.sheet + ' / ' + dateFact.header + ': past due ' + dateFact.value);
        }
      });
      if (part.remaining === 0 && part.schedule > 0 &&
        (part.sourceCritical || part.materialIssue || sourceFacts.pastSignals.length)) {
        pastReasons.push('Completed schedule with a workbook critical/shortage signal');
      }
      part.pastCriticalReasons = Array.from(new Set(pastReasons));
      part.isPastCritical = part.pastCriticalReasons.length > 0;
      part.isUpcomingCritical = !part.isPastCritical && part.status === 'Critical';
      parts.push(part);
    });

    if (!parts.length) return '';
    const criticalCount = parts.filter(part => part.status === 'Critical').length;
    const riskCount = parts.filter(part => part.status === 'At risk').length;
    const priorityCount = parts.filter(part =>
      part.status === 'Critical' || part.status === 'At risk' ||
      part.status === 'Review data' || part.status === 'Incomplete data'
    ).length;
    const planByUnit = new Map();
    parts.forEach(part => {
      const plan = part.productionPlan;
      if (plan != null) {
        const unit = String(part.unit || 'pcs');
        planByUnit.set(unit, (planByUnit.get(unit) || 0) + plan);
      }
    });
    const gapByUnit = new Map();
    parts.forEach(part => {
      if (part.dispatchGap > 0) {
        const unit = String(part.unit || 'pcs');
        gapByUnit.set(unit, (gapByUnit.get(unit) || 0) + part.dispatchGap);
      }
    });
    const gapLabel = gapByUnit.size
      ? Array.from(gapByUnit.entries()).map(entry => formatQty(entry[1]) + ' ' + escapeHtml(entry[0])).join(' / ')
      : '0';
    const anyPlan = parts.some(part => part.productionPlan != null);
    const planLabel = planByUnit.size
      ? Array.from(planByUnit.entries()).map(entry => formatQty(entry[1]) + ' ' + escapeHtml(entry[0])).join(' / ')
      : 'Not provided';
    const greenByUnit = new Map();
    parts.forEach(part => {
      if (part.greenHollowStock == null || part.greenHollowConflict) return;
      const unit = String(part.greenHollowUnit || 'workbook units');
      greenByUnit.set(unit, (greenByUnit.get(unit) || 0) + part.greenHollowStock);
    });
    const greenLabel = greenByUnit.size
      ? Array.from(greenByUnit.entries()).map(entry => formatQty(entry[1]) + ' ' + escapeHtml(entry[0])).join(' / ')
      : 'Not provided';
    const greenIncluded = parts.filter(part => part.greenHollowStock != null && !part.greenHollowConflict).length;

    const tableRows = parts.map(part => {
      const completionPct = part.schedule > 0 && part.completion != null
        ? formatQty((part.completion / part.schedule) * 100) + '%'
        : '—';
      const plan = part.productionPlan;
      const clText = Object.keys(part.clStages).filter(key => part.clStages[key] != null && part.clStages[key] !== 0)
        .map(key => key + ': ' + formatQty(part.clStages[key])).join('; ') || '—';
      const dispatchText = [
        'Balance ' + formatQty(part.dispatchBalance),
        'FG ' + formatQty(part.availableFg),
        'WIP ' + formatQty(part.availableWip)
      ].join('; ');
      const packingText = [
        'Balance ' + formatQty(part.packingBalance),
        'WIP ' + formatQty(part.packingWip)
      ].join('; ');
      const evidenceText = sourceEvidenceText(part);
      const searchable = searchablePartText(part, clText);
      return '<tr data-production-risk-row data-search="' + escapeHtml(searchable.toLowerCase()) + '">' +
        '<td>' + escapeHtml(part.customer || '—') + '</td>' +
        '<td>' + escapeHtml(part.partNo) + '<div class="sm">' + escapeHtml(part.partName || '') + '</div></td>' +
        '<td>' + formatQty(part.schedule) + '</td>' +
        '<td>' + formatQty(part.completion) + '</td>' +
        '<td>' + formatQty(part.remaining) + '</td>' +
        '<td>' + escapeHtml(greenHollowText(part)) +
          (part.greenHollowShortfall > 0 ? '<div class="sm">Short by ' + formatQty(part.greenHollowShortfall) + ' ' + escapeHtml(part.unit) + '</div>' : '') + '</td>' +
        '<td>' + escapeHtml(part.unit) + '</td>' +
        '<td>' + completionPct + '</td>' +
        '<td><span class="bd ' + statusClass(part.status) + '">' + escapeHtml(part.status) + '</span>' +
          (part.shortageReason ? '<div class="sm">' + escapeHtml(part.shortageReason) + '</div>' : '') + '</td>' +
        '<td>' + dispatchText + '<div class="sm">Uncovered: ' + formatQty(part.dispatchGap) + '</div></td>' +
        '<td>' + escapeHtml(clText) + '</td>' +
        '<td>' + packingText + '</td>' +
        '<td>' + (part.summaryWip ? escapeHtml(part.summaryWip) : '—') +
          (part.productionWip == null ? '' : '<div class="sm">Production AV WIP: ' + formatQty(part.productionWip) + '</div>') +
          (plan == null ? '' : '<div class="sm">Plan: ' + formatQty(plan) + '</div>') + '</td>' +
        '<td>' + escapeHtml(evidenceText) + '</td>' +
        '<td>' + escapeHtml(part.bopCheck) + '</td>' +
        '<td>' + escapeHtml(part.recommendation) + '</td></tr>';
    }).join('');

    const evidenceSheetNames = sheets.filter(sheet => {
      const keyCols = rowKeyCols(sheet);
      return keyCols.part >= 0 && sheet.head.some(header =>
        GREEN_HOLLOW_COLUMN.test(String(header || '')) ||
        RISK_COLUMN.test(String(header || '')) ||
        /due date|delivery date|dispatch date|required date|commit date/i.test(String(header || ''))
      );
    }).map(sheet => sheet.name);
    const sourceNames = [
      summary.name,
      dispatchSheet ? dispatchSheet.name : '',
      productionSheet ? productionSheet.name : '',
      packingSheet ? packingSheet.name : '',
      clSheet ? clSheet.name : '',
      bopSheet ? bopSheet.name : '',
      ...evidenceSheetNames
    ].filter(Boolean).filter((name, index, list) => list.indexOf(name) === index).join(', ');

    if (criticalOnly) return renderCriticalParts(parts, sourceNames, workbookName);

    return '<section class="production-risk" style="margin-top:24px">' +
      '<div class="sh"><div><h2>Production Risk &amp; Planning</h2>' +
      '<div class="sm">Separate, source-backed view based on: ' + escapeHtml(sourceNames) + '</div></div></div>' +
      '<div class="grid g4" style="margin:12px 0">' +
      '<div class="card kpi"><div class="n">Critical parts</div><div class="v">' + criticalCount + '</div><div class="n">Workbook shortage / urgent cover</div></div>' +
      '<div class="card kpi"><div class="n">At-risk parts</div><div class="v">' + riskCount + '</div><div class="n">Workbook cover rules</div></div>' +
      '<div class="card kpi"><div class="n">Uncovered dispatch qty</div><div class="v">' + gapLabel + '</div><div class="n">Dispatch balance less available FG</div></div>' +
      '<div class="card kpi"><div class="n">Workbook production plan</div><div class="v">' +
        (anyPlan ? planLabel : 'Not provided') + '</div><div class="n">Source field: ' + escapeHtml(planSourceLabel) + '</div></div>' +
      '<div class="card kpi"><div class="n">Green Hollow stock</div><div class="v">' + greenLabel + '</div><div class="n">Sum of ' + greenIncluded + ' unambiguous per-part values</div></div></div>' +
      '<div class="sm" style="margin:0 0 10px">Remaining = Total Schedule − Total Completion Qty. Dispatch uncovered = Dispatch Balance − Available FG when both fields exist; otherwise the Summary Balance is shown. Green Hollow stock is reported separately and is never added to FG or WIP. A Green Hollow shortfall is compared with Remaining only when both UOMs match or are both absent; confirm workbook units before planning.</div>' +
      '<div style="display:flex;gap:10px;align-items:center;margin:10px 0">' +
      '<input type="search" data-production-risk-search placeholder="Search customer, part number, status, material, or action..." aria-label="Search production risk parts" style="max-width:460px;width:100%">' +
      '<span class="sm" data-production-risk-count>' + parts.length + ' parts · ' + priorityCount + ' priority/review</span></div>' +
      renderPriorityParts(parts) +
      '<div class="tw"><table><thead><tr><th>Customer</th><th>Part No. / Name</th><th>Total Schedule</th><th>Total Completion Qty</th><th>Remaining</th><th>Green Hollow Stock</th><th>Unit</th><th>Completion</th><th>Status</th><th>Dispatch: balance / FG / WIP</th><th>CL WIP stages</th><th>Packing: balance / WIP</th><th>Other WIP / plan (not summed)</th><th>Other sheet evidence / dates</th><th>BOP material check</th><th>Planning action</th></tr></thead><tbody>' +
      tableRows + '</tbody></table></div>' +
      '<details style="margin-top:10px"><summary>Deterministic rules and planning limits</summary><p class="sm">This section uses fixed rules and workbook values only; no AI-generated analysis is used. It checks matching customer/part rows for shortage, status, remarks, availability, material, due-date, and delivery-date fields across the workbook. Critical: an explicit unresolved shortage signal with work remaining, or 3 or fewer workbook days of cover; a Green Hollow shortfall becomes Critical when stock is zero or cover is 3 days or less. At risk: uncovered dispatch, Green Hollow stock below remaining quantity, a plan warning, a review signal, or 7 or fewer days of cover. Green Hollow values from conflicting sources are shown for review and excluded from totals. Stock is compared to remaining quantity only as a workbook-based indicator; it is not added to FG/WIP. The 3/7-day defaults are not a dated forecast. Capacity, lead time, and material allocation are never invented. WIP stages remain separate to avoid double counting.</p></details>' +
      renderBop(bopRows) +
      '</section>';
  }

  global.JayshreeProductionRisk = {
    hasParts: sheets => !!findSummary(sheets || []),
    hasStageData: sheets => {
      const analysis = analyzeStages(sheets);
      return !!analysis.stages.length && !!analysis.parts.length;
    },
    renderCritical: (sheets, workbookName) => render(sheets, true, workbookName),
    renderStages: (sheets, workbookName) => renderStages(sheets, workbookName),
    analyzeStages: analyzeStages
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('input', event => {
      const input = event.target;
      if (input && input.matches('[data-critical-parts-search]')) {
        const page = input.closest('.critical-parts');
        if (!page) return;
        const query = normalize(input.value);
        const rows = Array.from(page.querySelectorAll('[data-critical-part]'));
        let visible = 0;
        rows.forEach(row => {
          const show = !query || normalize(row.getAttribute('data-search')).indexOf(query) >= 0;
          row.hidden = !show;
          if (show) visible += 1;
        });
        const count = page.querySelector('[data-critical-parts-count]');
        if (count) count.textContent = visible + ' of ' + rows.length + ' critical parts';
        return;
      }
      if (input && input.matches('[data-production-stages-search]')) {
        const section = input.closest('.production-stages');
        if (!section) return;
        const query = normalize(input.value);
        const rows = Array.from(section.querySelectorAll('[data-production-stage-row]'));
        let visible = 0;
        rows.forEach(row => {
          const show = !query || normalize(row.getAttribute('data-search')).indexOf(query) >= 0;
          row.hidden = !show;
          if (show) visible += 1;
        });
        const count = section.querySelector('[data-production-stages-count]');
        if (count) count.textContent = visible + ' of ' + rows.length + ' parts';
        return;
      }
      if (!input || !input.matches('[data-production-risk-search]')) return;
      const section = input.closest('.production-risk');
      if (!section) return;
      const query = normalize(input.value);
      const rows = Array.from(section.querySelectorAll('[data-production-risk-row]'));
      const priorityRows = Array.from(section.querySelectorAll('[data-production-risk-priority-row]'));
      let visible = 0;
      let visiblePriority = 0;
      rows.concat(priorityRows).forEach(row => {
        const show = !query || normalize(row.getAttribute('data-search')).indexOf(query) >= 0;
        row.hidden = !show;
        if (show && row.hasAttribute('data-production-risk-row')) visible += 1;
        if (show && row.hasAttribute('data-production-risk-priority-row')) visiblePriority += 1;
      });
      const count = section.querySelector('[data-production-risk-count]');
      if (count) count.textContent = visible + ' of ' + rows.length + ' parts · ' + visiblePriority + ' priority';
    });
  }
})(window);
