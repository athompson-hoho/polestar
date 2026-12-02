'use strict';
// A guide row's item icon (UI/RowItems.lua, #4991): a Use row wears its item's icon, a Collect row the item it
// collects; the icon is a secure button outside the guide's frame tree that uses the item, shows its tooltip and
// links it. Real UI + QoL over the UI Engine contract, with the client's combat protection on the buttons'
// holder: an addon call that changes a secure frame under it in combat fails the test.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { runAddon } = require('./helpers/lua');

const BEFORE = `
local M = stub.Methods
-- A row's width from its left and right anchors, as the client derives it (the name targets' overlay covers the
-- whole row; tests/ui-name-targets.test.js).
local getWidth = M.GetWidth
function M.GetWidth(self)
	if (self.width or 0) > 0 then return getWidth(self) end
	local left, right
	for i = 1, self:GetNumPoints() do
		local point, relative, _, x = self:GetPoint(i)
		if point == "TOPLEFT" then left = { relative, x } end
		if point == "TOPRIGHT" then right = { relative, x } end
	end
	if left and right and left[1] == right[1] and left[1] then
		return left[1]:GetWidth() + right[2] - left[2]
	end
	return getWidth(self)
end
for _, name in ipairs({ "SetSize", "SetWidth", "SetHeight", "SetPoint", "ClearAllPoints", "SetParent", "SetFrameStrata",
	"SetFrameLevel", "EnableMouse", "Show", "Hide", "SetAttribute" }) do
	local original = M[name]
	M[name] = function(self, ...)
		local ri = Polestar and Polestar.UI and Polestar.UI.RowItems
		local owned = ri and ri.holder and (self == ri.holder or self:GetParent() == ri.holder)
		if owned and stub.inCombat then error("protected call in combat: " .. name, 2) end
		if original then return original(self, ...) end
	end
end
-- The name targets' holder: the client's secure visibility driver.
local drivers = {}
local function applyDriver(frame)
	local show = not stub.inCombat
	if frame.shown ~= show then
		frame.shown = show
		stub.RunScript(frame, show and "OnShow" or "OnHide")
	end
end
function RegisterStateDriver(frame, state, condition) drivers[frame] = condition; applyDriver(frame) end
function UnregisterStateDriver(frame) drivers[frame] = nil end
function stub.qol.combat(on)
	stub.inCombat = on and true or false
	for frame in pairs(drivers) do applyDriver(frame) end
	stub.fire(on and "PLAYER_REGEN_DISABLED" or "PLAYER_REGEN_ENABLED")
end
`;

// Step 3 of the sample guide as the Toxin Extractor's Use goal and the Gloomrise Toxin Samples' Collect goal of
// quest 96241 (Ashenvale & Thousand Needles, guides/forever/horde/07-ashenvale.guide: use 273015, collect 273001),
// and a kill to keep the arrow on.
const HELPERS = `
local GF, RI, NT, q = Polestar.UI.GuideFrame, Polestar.UI.RowItems, Polestar.UI.NameTargets, stub.qol
local F = PolestarGuideFrame
local C = Polestar.Compat
local USE, SAMPLE = 273015, 273001
bags = { [USE] = 1 }
C.GetItemCount = function(id) return bags[id] or 0 end
C.ItemIcon = function(id) return "item" .. id end
C.ItemLink = function(id) return "|Hitem:" .. id .. "|h[item " .. id .. "]|h" end
C_Container = {
	GetContainerNumSlots = function(bag) return bag == 0 and 4 or 0 end,
	GetContainerItemInfo = function(bag, slot)
		if bag == 0 and slot == 2 and (bags[USE] or 0) > 0 then return { itemID = USE, stackCount = 1, hyperlink = "|Hitem:273015::::::::20|h[Toxin Extractor]|h" } end
	end,
}
local step = uistub.guides[uistub.elwynn].steps[3]
step.goals = {
	{ t = "use", verb = "Use", subject = "Toxin Extractor", subjectKind = "item", item = USE, quest = 96241,
		progress = { cur = 0, max = 5 }, map = 1412, x = 33.6, y = 12.8, status = "active" },
	{ t = "collect", verb = "Collect", subject = "Gloomrise Toxin Samples", subjectKind = "item", item = SAMPLE, quest = 96241,
		progress = { cur = 0, max = 5 }, map = 1412, x = 33.6, y = 12.8, status = "active" },
	{ t = "kill", verb = "Kill", subject = "Kobold Vermin", subjectKind = "npc", npc = 6, quest = 7, progress = { cur = 7, max = 10 },
		map = 1429, x = 47.6, y = 35.1, status = "active" },
}
local function settle() stub.advance(0.1) end
local function rowFor(subject)
	for _, row in ipairs(GF.rows) do if row:IsShown() and row.psGoal and row.psGoal.subject == subject then return row end end
end
local function buttonFor(row)
	for _, b in ipairs(RI.buttons) do if b.psOwner == row and b:IsShown() then return b end end
end
local function calls(name)
	local n = 0
	for _, c in ipairs(uistub.calls) do if c[1] == name then n = n + 1 end end
	return n
end
local function tipHas(text)
	for _, l in ipairs(GameTooltip.lines) do if l == text then return true end end
	return false
end
`;

function run(script, { before = '' } = {}) {
	return runAddon({
		stubs: ['stub_ui.lua', 'stub_qol.lua'],
		before: `${BEFORE}\n${before}`,
		addons: [{ name: 'Polestar', files: ['Core/Core.xml', 'Theme/Theme.xml', 'UI/UI.xml', 'QoL/QoL.xml'] }],
		script: `uistub.install()\nstub.login()\n${HELPERS}\n${script}`,
	}).emitted;
}

test('a Use row and a Collect row wear their items\' icons; each icon is a named secure button over it, the Use one armed with its item', () => {
	const [out] = run(`
		uistub.setGuide(uistub.elwynn, 3)
		settle()
		local use, collect, kill = rowFor("Toxin Extractor"), rowFor("Gloomrise Toxin Samples"), rowFor("Kobold Vermin")
		local ub, cb = buttonFor(use), buttonFor(collect)
		local function geo(f) return { f:GetLeft(), f:GetTop(), f:GetWidth(), f:GetHeight() } end
		local scale = use:GetEffectiveScale() / UIParent:GetEffectiveScale()
		emit({
			icons = { use.Icon:GetTexture(), collect.Icon:GetTexture(), kill.Icon:GetTexture() == Polestar.Theme.VerbIcon("kill") },
			grey = { use.Icon.desaturated or false, collect.Icon.desaturated or false },
			use = ub and { name = ub:GetName(), secure = ub.secure == true, holder = ub:GetParent() == RI.holder, root = RI.holder:GetParent() == UIParent,
				type1 = ub:GetAttribute("type1"), type = ub:GetAttribute("type") or false, item = ub:GetAttribute("item"),
				over = ub.psRegion == use.Icon, above = ub:GetFrameLevel() > use:GetFrameLevel() + 2, pad = use.psItemButton == ub },
			collect = cb and { type1 = cb:GetAttribute("type1") or false, item = cb:GetAttribute("item") or false, region = cb.psRegion == collect.Icon },
			kill = buttonFor(kill) ~= nil,
			size = { ub:GetWidth(), use.Icon:GetWidth() * scale },
			ordinary = not F.secure and not use.secure,
		})`);
	assert.deepEqual(out.icons, ['item273015', 'item273001', true]);
	assert.deepEqual(out.grey, [false, true], 'the samples are not in the bags yet');
	assert.deepEqual(out.use, { name: 'PolestarRowItem1', secure: true, holder: true, root: true, type1: 'item', type: false,
		item: 'item:273015', over: true, above: true, pad: true });
	assert.deepEqual(out.collect, { type1: false, item: false, region: true });
	assert.equal(out.kill, false, 'a kill row keeps its glyph and gets no button');
	assert.equal(out.size[0], out.size[1], 'the button is the icon\'s size');
	assert.equal(out.ordinary, true, 'the guide window and its rows stay unprotected');
});

test('a left click on the Use icon uses the item and nothing else; on the Collect icon it is the row\'s click; right-click is the row\'s menu', () => {
	const [out] = run(`
		uistub.setGuide(uistub.elwynn, 3)
		settle()
		local ub, cb = buttonFor(rowFor("Toxin Extractor")), buttonFor(rowFor("Gloomrise Toxin Samples"))
		local ran, aim = {}, calls("AimGoal")
		stub.mouseClick(ub, ran)
		local useAimed = calls("AimGoal") - aim
		stub.mouseClick(cb, ran)
		local collectAimed = calls("AimGoal") - aim - useAimed
		local menuBefore = PolestarMenu ~= nil and PolestarMenu:IsShown()
		stub.mouseClick(ub, ran, "RightButton")
		emit({ ran = ran, useAimed = useAimed, collectAimed = collectAimed, menu = { before = menuBefore, after = PolestarMenu ~= nil and PolestarMenu:IsShown() } })`);
	assert.deepEqual(out.ran, [['item', 'item:273015']], 'the Use icon is the item\'s secure click; the Collect one and a right-click run nothing secure');
	assert.equal(out.useAimed, 0, 'using the item does not point the arrow');
	assert.equal(out.collectAimed, 1, 'the Collect icon points the arrow, as its row does');
	assert.deepEqual(out.menu, { before: false, after: true }, 'a right-click on the icon opens the row\'s menu');
});

test('hovering the icon shows the game\'s tooltip of the copy in the bags and the row\'s hover wash; the row\'s own hover already shows the item\'s tooltip', () => {
	const [out] = run(`
		uistub.setGuide(uistub.elwynn, 3)
		settle()
		local use = rowFor("Toxin Extractor")
		local ub = buttonFor(use)
		stub.RunScript(ub, "OnEnter")
		local icon = { owner = GameTooltip:GetOwner() == ub, link = GameTooltip.link, use = tipHas("Click to use it."),
			link2 = tipHas("Shift-click: link in chat."), wash = use.Hover:IsShown() }
		stub.RunScript(ub, "OnLeave")
		local left = { wash = use.Hover:IsShown(), tip = GameTooltip:GetOwner() == ub and GameTooltip:IsShown() }
		stub.RunScript(use, "OnEnter")
		emit({ icon = icon, left = left, row = { owner = GameTooltip:GetOwner() == use, link = GameTooltip.link } })`);
	assert.deepEqual(out.icon, { owner: true, link: '|Hitem:273015::::::::20|h[Toxin Extractor]|h', use: true, link2: true, wash: true });
	assert.deepEqual(out.left, { wash: false, tip: false });
	assert.deepEqual(out.row, { owner: true, link: 'item:273015' });
});

test('an item not in the bags: the icon greyed with "Not in your bags", and a click on a Use icon does nothing', () => {
	const [out] = run(`
		bags[USE] = 0
		uistub.setGuide(uistub.elwynn, 3)
		settle()
		local use = rowFor("Toxin Extractor")
		local ub = buttonFor(use)
		local _, _, _, alpha = use.Icon:GetVertexColor()
		stub.RunScript(ub, "OnEnter")
		local missing = { grey = use.Icon.desaturated, alpha = alpha, type1 = ub:GetAttribute("type1") or false, item = ub:GetAttribute("item") or false,
			tip = tipHas("Not in your bags"), use = tipHas("Click to use it."), link = GameTooltip.link }
		local ran, aim = {}, calls("AimGoal")
		stub.mouseClick(ub, ran)
		local clicked = { ran = #ran, aimed = calls("AimGoal") - aim }
		-- It comes into the bags: armed and in colour at the bags' update.
		bags[USE] = 1
		stub.fire("BAG_UPDATE_DELAYED")
		local _, _, _, back = use.Icon:GetVertexColor()
		emit({ missing = missing, clicked = clicked, after = { grey = use.Icon.desaturated, alpha = back, type1 = ub:GetAttribute("type1"), item = ub:GetAttribute("item") } })`);
	assert.deepEqual(out.missing, { grey: true, alpha: 0.5, type1: false, item: false, tip: true, use: false, link: 'item:273015' });
	assert.deepEqual(out.clicked, { ran: 0, aimed: 0 });
	assert.deepEqual(out.after, { grey: false, alpha: 1, type1: 'item', item: 'item:273015' });
});

test('in a fight the Use icon keeps its item and its place and still uses the item; nothing secure changes until the fight ends', () => {
	const [out] = run(`
		uistub.setGuide(uistub.elwynn, 3)
		settle()
		local ub = buttonFor(rowFor("Toxin Extractor"))
		local place = { ub.psLeft, ub.psTop }
		q.combat(true)
		-- The step moves on and the bags change in the fight: the window repaints freely (no protected call errors).
		uistub.setStep(4)
		bags[USE] = 0
		stub.fire("BAG_UPDATE_DELAYED")
		Polestar.Set("ui.width", 420)
		settle()
		local ran = {}
		stub.mouseClick(ub, ran)
		local during = { shown = ub:IsShown(), item = ub:GetAttribute("item"), type1 = ub:GetAttribute("type1"), same = ub.psLeft == place[1] and ub.psTop == place[2], ran = ran,
			nameTargets = NT.holder == nil or not NT.holder:IsShown() }
		q.combat(false)
		settle()
		local shown = 0
		for _, b in ipairs(RI.buttons) do if b:IsShown() then shown = shown + 1 end end
		emit({ during = during, after = { shown = shown, item = ub:GetAttribute("item") or false } })`);
	assert.deepEqual(out.during, { shown: true, item: 'item:273015', type1: 'item', same: true, ran: [['item', 'item:273015']], nameTargets: true });
	assert.deepEqual(out.after, { shown: 0, item: false }, 'step 4 has no item rows: the buttons go once the fight ends');
});

test('a guide shown during a fight makes no buttons until it ends; hiding the window out of combat hides them', () => {
	const [out] = run(`
		uistub.setGuide(uistub.elwynn, 3)
		settle()
		local during = { count = #RI.buttons, holder = RI.holder ~= nil, icon = rowFor("Toxin Extractor").Icon:GetTexture() }
		q.combat(false)
		settle()
		local after = buttonFor(rowFor("Toxin Extractor")) ~= nil
		F:Hide()
		local hidden = RI.buttons[1]:IsShown()
		F:Show()
		settle()
		emit({ during = during, after = after, hidden = hidden, back = buttonFor(rowFor("Toxin Extractor")) ~= nil })`, { before: 'stub.inCombat = true' });
	assert.deepEqual(out.during, { count: 0, holder: false, icon: 'item273015' });
	assert.equal(out.after, true);
	assert.equal(out.hidden, false);
	assert.equal(out.back, true);
});

test('Shift-click on the icon links the item in chat, as from the bags, with no use and no arrow', () => {
	const [out] = run(`
		uistub.setGuide(uistub.elwynn, 3)
		settle()
		local linked = {}
		IsModifiedClick = function() return true end
		HandleModifiedItemClick = function(link) linked[#linked + 1] = link end
		local cb = buttonFor(rowFor("Gloomrise Toxin Samples"))
		local aim = calls("AimGoal")
		stub.RunScript(cb, "PostClick", "LeftButton", false)
		emit({ linked = linked, aimed = calls("AimGoal") - aim })`);
	assert.deepEqual(out.linked, ['|Hitem:273001|h[item 273001]|h']);
	assert.equal(out.aimed, 0);
});

test('with clickable names on, a Collect icon takes the click over the row\'s name overlay; the rest of the row is the overlay\'s', () => {
	const [out] = run(`
		Polestar.Set("qol.guideNameTarget", true)
		-- A creature to target for the collect row (the sample guide's wolf).
		step.goals[2].source = { name = "Young Wolf", kind = "npc", enemy = true }
		uistub.setGuide(uistub.elwynn, 3)
		settle()
		local use = rowFor("Gloomrise Toxin Samples")
		local ub = buttonFor(use)
		local nt
		for _, b in ipairs(NT.buttons) do if b.psOwner == use and b:IsVisible() then nt = b end end
		emit({ nt = nt ~= nil, above = nt and ub:GetFrameLevel() > nt:GetFrameLevel() and ub:GetFrameStrata() == nt:GetFrameStrata(),
			inside = nt and ub.psLeft >= nt.psLeft and ub.psLeft + ub.psWidth <= nt.psLeft + nt.psWidth and ub.psWidth < nt.psWidth })`);
	assert.deepEqual(out, { nt: true, above: true, inside: true });
});

// The Atlas layout (Polestar_Skins) restyles the same goal rows; compact mode is the same window with the step alone.
test('under the Atlas layout and in compact mode the Use row still wears its item and its button sits over the icon', () => {
	const out = runAddon({
		stubs: ['stub_ui.lua', 'stub_qol.lua'],
		before: BEFORE,
		addons: [{ name: 'Polestar', files: ['Core/Core.xml', 'Theme/Theme.xml', 'UI/UI.xml', 'QoL/QoL.xml'] },
			{ name: 'Polestar_Skins', files: ['Skins/Atlas/Atlas.lua', 'Layouts/Atlas/Atlas.lua'] }],
		script: `uistub.install()\nstub.login()\n${HELPERS}
		local function look(tag)
			GF.Render(); GF.Layout(); settle()
			local use = rowFor("Toxin Extractor")
			local b = use and buttonFor(use)
			local scale = use and use:GetEffectiveScale() / UIParent:GetEffectiveScale() or 1
			emit({ tag = tag, layout = Polestar.Theme.LayoutId() or false, compact = Polestar.Get("ui.compact") and true or false, icon = use and use.Icon:GetTexture() or false, over = b ~= nil and b.psRegion == use.Icon,
				item = b and b:GetAttribute("item") or false, at = b ~= nil and math.abs(b.psLeft - use.Icon:GetLeft() * scale) < 0.01 })
		end
		uistub.setGuide(uistub.elwynn, 3)
		Polestar.Theme.SetLayout("atlas")
		look("atlas")
		Polestar.Set("ui.compact", true)
		look("atlas compact")
		Polestar.Theme.SetLayout()
		look("compact")`,
	}).emitted;
	assert.deepEqual(out.map((o) => [o.tag, o.layout, o.compact]), [['atlas', 'atlas', false], ['atlas compact', 'atlas', true], ['compact', false, true]]);
	for (const o of out) {
		const { tag, layout, compact, ...rest } = o;
		assert.deepEqual(rest, { icon: 'item273015', over: true, item: 'item:273015', at: true }, tag);
	}
});
