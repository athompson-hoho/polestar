-- The item icon on a guide row (#4991). A Use row ("Use Toxin Extractor 0/5") wears the item it uses and a Collect
-- row the item it collects, in place of the verb's glyph (GF.GoalIcon), greyed while the item is not in the bags.
-- The icon is a button of its own:
--   * hover: the game's tooltip of the item as the bags show it (its copy there), or "Not in your bags";
--   * left click on a Use row's icon: uses the item, as a click in the bags would (a secure action button,
--     type1 "item"); nothing while the item is not in the bags. On a Collect row's icon: the row's own click
--     (it points the arrow, or targets with "Click objectives to target");
--   * Shift-click: the item's link in chat (W.ItemClick: Ctrl and Alt as on a bag item); right-click: the row's.
-- With the gamepad, A on a Use row is that row's button (named PolestarRowItem<n>, UI/GamepadGuide.lua).
--
-- As the name targets (UI/NameTargets.lua) the buttons live outside the guide's frame tree, under a holder of
-- UIParent, placed over the row's icon in UIParent's own coordinates, so the window moves, hides and repaints
-- freely in a fight. Unlike the name targets they stay through a fight, where the item is wanted: attributes,
-- size, place, Show and Hide change only out of combat, and what changes in a fight waits for
-- PLAYER_REGEN_ENABLED while each button keeps the item and the place it had (as the quest item button does,
-- QoL/Buttons.lua). The icon's grey and the tooltip follow the bags at any time.
local ADDON, ns = ...
local UI, L = ns.UI, ns.L
local RowItems = { buttons = {}, PREFIX = "PolestarRowItem" }
UI.RowItems = RowItems

local guide, provider, watcher, holder
local active = 0
local NONE = {}
local function locked()
	return InCombatLockdown and InCombatLockdown()
end

-- The item a goal row's icon stands for, and whether a click uses it: an open Use or Collect goal's item.
-- -> itemID, use | nil
function RowItems.Of(goal)
	if type(goal) ~= "table" or type(goal.item) ~= "number" then return nil end
	if goal.status == "done" or goal.status == "skipped" or goal.status == "na" or goal.dismissed then return nil end
	if goal.t == "use" then return goal.item, true end
	if goal.t == "collect" then return goal.item, false end
	return nil
end

function RowItems.Held(item)
	local C = ns.Compat
	return type(item) == "number" and C and C.GetItemCount and (C.GetItemCount(item) or 0) > 0 or false
end

-- The row's icon: the item's art as it is, or greyed while the item is not in the bags.
function RowItems.PaintIcon(icon, item)
	if not icon then return end
	local held = RowItems.Held(item)
	if icon.SetDesaturated then icon:SetDesaturated(not held) end
	icon:SetVertexColor(1, 1, 1, held and 1 or 0.5)
end

-- The copy of the item in the bags (its link: the tooltip the bags show, its suffix and charges), or nil.
local function bagCopy(item)
	local C = C_Container
	if not (C and C.GetContainerNumSlots and C.GetContainerItemInfo) then return nil end
	for bag = 0, NUM_TOTAL_EQUIPPED_BAG_SLOTS or NUM_BAG_SLOTS or 4 do
		for slot = 1, C.GetContainerNumSlots(bag) or 0 do
			local info = C.GetContainerItemInfo(bag, slot)
			if info and info.itemID == item and type(info.hyperlink) == "string" then return info.hyperlink end
		end
	end
	return nil
end

local function ownerScript(b, script, ...)
	local owner = b.psOwner
	local fn = owner and owner:GetScript(script)
	if fn then fn(owner, ...) end
end

local function leave(b)
	if not b.psHover then return end
	b.psHover = nil
	local owner = b.psOwner
	if owner and owner.Hover then owner.Hover:Hide() end
	local W = ns.Widgets
	if W and W.HideTooltip then W.HideTooltip(b) end
end

local function enter(b)
	local item, W = b.psItem, ns.Widgets
	if not (item and W and W.ItemTip) then return end
	b.psHover = true
	local owner = b.psOwner
	if owner and owner.Hover then owner.Hover:Show() end
	local GF = UI.GuideFrame
	if GF and GF.HoverIn then GF.HoverIn() end
	local held = RowItems.Held(item)
	local Theme = ns.Theme
	W.ItemTip(b, held and bagCopy(item) or item, function(tip)
		if not held then
			tip:AddLine(L["Not in your bags"], Theme.TipColor("warning"))
		elseif b.psUse then
			tip:AddLine(L["Click to use it."], Theme.Accent())
		end
		if not (ns.GamepadUI and ns.GamepadUI()) then tip:AddLine(L["Shift-click: link in chat."], Theme.TipColor("textDim")) end
	end, GF and GF.TooltipAnchor and GF.TooltipAnchor() or nil)
end

function RowItems.Hide()
	if watcher then watcher:Hide() end
	for _, b in ipairs(RowItems.buttons) do leave(b) end
	if locked() then return end
	for _, b in ipairs(RowItems.buttons) do b:Hide() end
end

local function createButton(i)
	if not holder then
		holder = CreateFrame("Frame", nil, UIParent)
		holder:SetSize(1, 1)
		RowItems.holder = holder
	end
	local b = CreateFrame("Button", RowItems.PREFIX .. i, holder, "SecureActionButtonTemplate")
	b:Hide()
	-- The left and the right button alone: the game's ping key can be a mouse button (#4252).
	b:RegisterForClicks("LeftButtonUp", "LeftButtonDown", "RightButtonUp", "RightButtonDown")
	b:SetAttribute("useOnKeyDown", false)
	b:SetScript("OnEnter", enter)
	b:SetScript("OnLeave", leave)
	b:SetScript("OnHide", leave)
	-- OnClick is SecureActionButtonTemplate's ("type1" answers an unmodified left click alone). The rest after it.
	b:HookScript("PostClick", function(self, mouse, down)
		if down then return end
		local item = self.psItem
		if mouse == "LeftButton" and IsModifiedClick and IsModifiedClick() then
			local W = ns.Widgets
			if item and W and W.ItemClick and W.ItemClick(item) then return end
		end
		-- A right-click is the row's; so is a left click on an icon that uses nothing (a Collect row's).
		if mouse == "RightButton" or (mouse == "LeftButton" and not self.psUse) then ownerScript(self, "OnClick", mouse) end
	end)
	RowItems.buttons[i] = b
	return b
end

local function place(b)
	local owner, region = b.psOwner, b.psRegion
	if not (guide and guide:IsVisible() and owner and owner:IsVisible() and region and region:IsVisible())
		or (guide.GetEffectiveAlpha and guide:GetEffectiveAlpha() <= 0) then
		b:Hide()
		return
	end
	local left, top = region:GetLeft(), region:GetTop()
	if not left or not top then b:Hide(); return end
	local scale = owner:GetEffectiveScale() / UIParent:GetEffectiveScale()
	local width, height = region:GetWidth() * scale, region:GetHeight() * scale
	if width <= 0 or height <= 0 then b:Hide(); return end
	left, top = left * scale, top * scale
	-- Absolute UIParent coordinates: no protected anchor points at a guide frame.
	if b.psLeft ~= left or b.psTop ~= top or b.psWidth ~= width or b.psHeight ~= height then
		b:ClearAllPoints()
		b:SetPoint("TOPLEFT", UIParent, "BOTTOMLEFT", left, top)
		b:SetSize(width, height)
		b.psLeft, b.psTop, b.psWidth, b.psHeight = left, top, width, height
	end
	-- Over the row (+1), the name target's overlay on it and that overlay's controls (+2, UI/NameTargets.lua).
	local strata, level = owner:GetFrameStrata(), owner:GetFrameLevel() + 3
	if b:GetFrameStrata() ~= strata then b:SetFrameStrata(strata) end
	if b:GetFrameLevel() ~= level then b:SetFrameLevel(level) end
	if not b:IsShown() then b:Show() end
end

local function release(b)
	b:Hide()
	b:SetAttribute("type1", nil)
	b:SetAttribute("item", nil)
	local owner = b.psOwner
	if owner and rawget(owner, "psItemButton") == b then owner.psItemButton = nil end
	b.psOwner, b.psRegion, b.psItem, b.psUse = nil, nil, nil, nil
end

-- The provider's rows: their icons greyed or not at any time; out of combat, a button over each, armed with its
-- item while the item is in the bags.
function RowItems.Refresh()
	local entries = (guide and provider and guide:IsVisible()) and provider() or NONE
	for _, e in ipairs(entries) do RowItems.PaintIcon(e.icon, e.item) end
	if locked() then return end
	active = 0
	for _, e in ipairs(entries) do
		active = active + 1
		local b = RowItems.buttons[active] or createButton(active)
		if b.psOwner ~= e.owner or b.psItem ~= e.item then leave(b) end
		local owner = b.psOwner
		if owner and owner ~= e.owner and rawget(owner, "psItemButton") == b then owner.psItemButton = nil end
		b.psOwner, b.psRegion, b.psItem, b.psUse = e.owner, e.icon, e.item, e.use and true or nil
		e.owner.psItemButton = b
		local want = e.use and RowItems.Held(e.item) and ("item:" .. e.item) or nil
		if b:GetAttribute("item") ~= want then
			b:SetAttribute("type1", want and "item" or nil)
			b:SetAttribute("item", want)
		end
		place(b)
	end
	for i = active + 1, #RowItems.buttons do release(RowItems.buttons[i]) end
	if watcher then watcher:SetShown(active > 0) end
end

-- getRows() -> { { owner = row, icon = row's icon texture, item = itemID, use = bool }, ... }: the rows in sight
-- whose icon is their item. The short position watch follows the window's animation and dragging.
function RowItems.Bind(frame, getRows)
	guide, provider = frame, getRows
	watcher = CreateFrame("Frame", nil, frame)
	watcher:Hide()
	local elapsed = 0
	watcher:SetScript("OnUpdate", function(_, dt)
		if locked() then return end
		elapsed = elapsed + dt
		if elapsed < 0.05 then return end
		elapsed = 0
		for i = 1, active do place(RowItems.buttons[i]) end
	end)
	frame:HookScript("OnShow", RowItems.Refresh)
	frame:HookScript("OnHide", RowItems.Hide)
	RowItems.Refresh()
end

-- A fight's changes, once it ends; the bags' (an item looted, used up); hiding Polestar out of combat.
ns.RegisterEvent("PLAYER_REGEN_ENABLED", RowItems.Refresh)
ns.RegisterEvent("BAG_UPDATE_DELAYED", RowItems.Refresh)
ns.On("POLESTAR_HIDDEN", RowItems.Refresh)
