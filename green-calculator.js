// green-calculator.js
// Carbon and cost estimate for a QI project. A home-made estimator, not an NHS
// tool (it was called "NHS Net Zero Carbon Calculator" until 25 Dec 2026).
// Travel and electricity factors: UK Government GHG conversion factors 2026
// (DESNZ, flat file, revised): average car, unknown fuel, 0.26699 kg CO2e per
// mile; UK electricity generated 0.13096 kg CO2e per kWh. Travel cost: HMRC
// approved mileage rate, 45p per mile (first 10,000 miles). The waste and
// plastics factors are rough figures with no single published source.
import { state } from "./state.js";

const F = { car: 0.26699, elec: 0.13096, med: 2.5, plastic: 3.1, mile: 0.45, kwh: 0.28, medCost: 18, plasticCost: 4 };
const FIELDS = [['med-waste-input', 'medWaste'], ['plastic-waste-input', 'plastic'], ['travel-input', 'travelMiles'], ['energy-input', 'energy']];

export function renderGreenCalculator() {
    const container = document.getElementById('green-calculator-container');
    if (!container) return;
    const saved = (state.projectData && state.projectData.greenEstimate) || {};
    const v = k => (saved[k] === undefined || saved[k] === null || saved[k] === '' ? '' : String(Number(saved[k]) || 0));

    container.innerHTML = `
        <div class="bg-emerald-50 p-6 rounded-xl border border-emerald-200 mt-6">
            <h3 class="text-lg font-bold text-emerald-800 mb-1 flex items-center gap-2">
                <svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5 text-emerald-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 22 16 8"/><path d="M3.47 12.53 5 11l1.53 1.53a3.5 3.5 0 0 1 0 4.94L5 19l-1.53-1.53a3.5 3.5 0 0 1 0-4.94z"/><path d="M7.47 8.53 9 7l1.53 1.53a3.5 3.5 0 0 1 0 4.94L9 15l-1.53-1.53a3.5 3.5 0 0 1 0-4.94z"/><path d="M11.47 4.53 13 3l1.53 1.53a3.5 3.5 0 0 1 0 4.94L13 11l-1.53-1.53a3.5 3.5 0 0 1 0-4.94z"/></svg>
                Carbon and cost estimate
            </h3>
            <p class="text-sm text-emerald-700 mb-3">A rough estimate of the environmental and financial savings from your QI project, saved with the project. The NHS aims to reach net zero for the emissions it controls directly by 2040.</p>
            <div class="bg-white border border-emerald-200 rounded-lg p-3 mb-5 text-xs text-slate-700 leading-relaxed">
                <strong class="text-emerald-800">Green QI.</strong> Think of the triple bottom line: outcomes for patients, plus environmental, social and financial impact.
                RCEM's <a href="https://greened.rcem.ac.uk/" target="_blank" rel="noopener" class="text-emerald-800 underline font-bold">GreenED</a> framework (bronze, silver, gold) lists actions for emergency departments, and the Centre for Sustainable Healthcare's
                <a href="https://www.susqi.org/" target="_blank" rel="noopener" class="text-emerald-800 underline font-bold">SusQI</a> approach shows how to build sustainability into a QI project. RCEM's SLO 11 guidance counts QI on environmental sustainability.
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                <div>
                    <label for="med-waste-input" class="block text-sm font-bold text-slate-700 mb-1">Medication Waste Reduced <span class="text-slate-400 font-normal text-xs">(kg/year)</span></label>
                    <input type="number" id="med-waste-input" value="${v('medWaste')}" min="0" step="0.1" class="w-full border border-slate-300 rounded-lg p-2 text-sm focus:ring-2 focus:ring-emerald-400 focus:border-transparent outline-none" placeholder="e.g. 26">
                    <p class="text-xs text-slate-400 mt-1">Rough factor: 2.5 kg CO₂e / kg · £18 / kg (no single published source)</p>
                </div>
                <div>
                    <label for="plastic-waste-input" class="block text-sm font-bold text-slate-700 mb-1">Disposable Plastics Reduced <span class="text-slate-400 font-normal text-xs">(kg/year)</span></label>
                    <input type="number" id="plastic-waste-input" value="${v('plastic')}" min="0" step="0.1" class="w-full border border-slate-300 rounded-lg p-2 text-sm focus:ring-2 focus:ring-emerald-400 focus:border-transparent outline-none" placeholder="e.g. 50">
                    <p class="text-xs text-slate-400 mt-1">Rough factor: 3.1 kg CO₂e / kg · £4 / kg (no single published source)</p>
                </div>
                <div>
                    <label for="travel-input" class="block text-sm font-bold text-slate-700 mb-1">Staff Travel Saved <span class="text-slate-400 font-normal text-xs">(miles/year, car)</span></label>
                    <input type="number" id="travel-input" value="${v('travelMiles')}" min="0" step="1" class="w-full border border-slate-300 rounded-lg p-2 text-sm focus:ring-2 focus:ring-emerald-400 focus:border-transparent outline-none" placeholder="e.g. 300">
                    <p class="text-xs text-slate-400 mt-1">Factor: ${F.car} kg CO₂e / mile (DESNZ 2026, average car) · £0.45 / mile (HMRC)</p>
                </div>
                <div>
                    <label for="energy-input" class="block text-sm font-bold text-slate-700 mb-1">Energy Saved <span class="text-slate-400 font-normal text-xs">(kWh/year)</span></label>
                    <input type="number" id="energy-input" value="${v('energy')}" min="0" step="1" class="w-full border border-slate-300 rounded-lg p-2 text-sm focus:ring-2 focus:ring-emerald-400 focus:border-transparent outline-none" placeholder="e.g. 200">
                    <p class="text-xs text-slate-400 mt-1">Factor: ${F.elec} kg CO₂e / kWh (DESNZ 2026, UK electricity) · £0.28 / kWh (check your trust's tariff)</p>
                </div>
            </div>

            <button onclick="window.calculateCarbonSavings()" class="bg-emerald-600 text-white px-5 py-2.5 rounded-lg font-bold hover:bg-emerald-700 transition-colors flex items-center gap-2 text-sm shadow-sm">
                <svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="2" width="16" height="20" rx="2"/><line x1="8" y1="6" x2="16" y2="6"/><line x1="8" y1="10" x2="16" y2="10"/><line x1="8" y1="14" x2="11" y2="14"/></svg>
                Calculate Savings
            </button>

            <div id="carbon-results" class="hidden mt-6">
                <!-- Summary result card rendered by JS -->
            </div>
        </div>
    `;
}

export function calculateCarbonSavings() {
    // Savings can't be negative: treat blank, invalid or negative entries as 0.
    const num = (id) => Math.max(0, parseFloat(document.getElementById(id)?.value) || 0);
    const medWaste   = num('med-waste-input');
    const plastic    = num('plastic-waste-input');
    const travel     = num('travel-input');   // miles
    const energy     = num('energy-input');
    // Kept with the project so it is there next time.
    if (state.projectData && !state.isReadOnly) {
        state.projectData.greenEstimate = { medWaste, plastic, travelMiles: travel, energy };
        if (window.saveData) window.saveData();
    }

    // CO₂e savings (kg/year)
    const medCO2     = medWaste  * F.med;
    const plasticCO2 = plastic   * F.plastic;
    const travelCO2  = travel    * F.car;
    const energyCO2  = energy    * F.elec;
    const totalCO2   = medCO2 + plasticCO2 + travelCO2 + energyCO2;

    // Cost savings (£/year)
    const medCost     = medWaste  * F.medCost;
    const plasticCost = plastic   * F.plasticCost;
    const travelCost  = travel    * F.mile;
    const energyCost  = energy    * F.kwh;
    const totalCost   = medCost + plasticCost + travelCost + energyCost;


    const resultsDiv = document.getElementById('carbon-results');
    if (!resultsDiv) return;

    const rows = [
        { label: 'Medication Waste',    co2: medCO2,     cost: medCost,     show: medWaste > 0 },
        { label: 'Disposable Plastics', co2: plasticCO2,  cost: plasticCost, show: plastic > 0 },
        { label: 'Staff Travel',        co2: travelCO2,   cost: travelCost,  show: travel > 0 },
        { label: 'Energy',              co2: energyCO2,   cost: energyCost,  show: energy > 0 }
    ].filter(r => r.show);

    resultsDiv.innerHTML = `
        <div class="bg-white rounded-xl border border-emerald-200 shadow-sm overflow-hidden">
            <div class="bg-gradient-to-r from-emerald-600 to-teal-600 p-5 text-white">
                <div class="text-xs font-bold uppercase tracking-wider opacity-80 mb-1">Estimated Annual Savings</div>
                <div class="flex items-end gap-6">
                    <div>
                        <div class="text-4xl font-black tracking-tight">${totalCO2.toFixed(1)}</div>
                        <div class="text-sm opacity-90 mt-0.5">kg CO₂e saved per year</div>
                    </div>
                    <div class="pb-1">
                        <div class="text-3xl font-bold">£${totalCost.toFixed(0)}</div>
                        <div class="text-sm opacity-90">estimated NHS cost saving</div>
                    </div>
                </div>
            </div>
            ${rows.length > 0 ? `
            <div class="p-4">
                <h5 class="text-xs font-bold text-slate-500 uppercase tracking-wider mb-3">Breakdown</h5>
                <div class="space-y-2">
                    ${rows.map(r => `
                        <div class="flex items-center justify-between text-sm">
                            <span class="text-slate-600">${r.label}</span>
                            <div class="flex items-center gap-4">
                                <span class="text-emerald-700 font-bold">${r.co2.toFixed(1)} kg CO₂e</span>
                                <span class="text-slate-500">£${r.cost.toFixed(0)}</span>
                            </div>
                        </div>
                    `).join('')}
                </div>
                <p class="text-xs text-slate-400 mt-4">Rough estimates. Travel and electricity use the UK Government's 2026 greenhouse gas conversion factors (DESNZ); waste and plastics use rough figures. Before quoting these, check them against the current DESNZ factors and your trust's own costs, and cite the source you used.</p>
            </div>
            ` : '<div class="p-4 text-sm text-slate-400">Enter values above to see the breakdown.</div>'}
        </div>
    `;
    resultsDiv.classList.remove('hidden');
}

window.calculateCarbonSavings = calculateCarbonSavings;
