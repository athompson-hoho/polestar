//! The target button on a Skinning step (addon/Polestar/QoL/Buttons.lua, Engine.AreaBeasts; #4839). The step is a `skill`
//! goal with `area` lines and no creature goal of its own, so the button stayed empty and the beasts the step sends you
//! to skin could not be targeted. Now it lists the beasts of the area the arrow leads to, most first, those the
//! character's Skinning rank can skin. The real Engine and QoL over tests/lua/stub_world.lua, the shipped node data's
//! creatures (Durotar's boars, scorpids and tigers).

use forge_addontest::{emitted, Addon, RunAddon, TEST_PACK, TEST_SOURCE};
use serde_json::{json, Value};

// Durotar (c = 1), 5000 yd across, an Orc of level 12 standing in Skull Rock with Skinning 80 of 150.
const WORLD: &str = r#"
local w = stub.world
w.addMap(1411, { name = "Durotar", c = 1, left = -10000, right = -15000, top = 0, bottom = -5000 })
w.race, w.raceName, w.faction = "Orc", "Orc", "Horde"
w.level = 12
w.learnSkill(393, "Skinning", 80, 150)
w.moveTo(1411, 55, 15)
"#;

// Skull Rock holds Mottled Boars (level 1) 63, Scorpid Workers (3) 51, Dire Mottled Boars (6) 20 and Elder Mottled
// Boars (8) 10; Thunder Ridge, farther off, Armored Scorpids (7) 40, Durotar Tigers (7) 30 and Venomtail Scorpids (9) 5.
// The levels are the node data's.
const SETUP: &str = r#"
local function box(x1, y1, x2, y2) return x1 .. "," .. y1 .. ";" .. x2 .. "," .. y1 .. ";" .. x2 .. "," .. y2 .. ";" .. x1 .. "," .. y2 end
function area(name, x1, y1, x2, y2, beasts)
	return { map = 1411, x = (x1 + x2) / 2, y = (y1 + y2) / 2, faction = "H", lvl = { min = 1, max = 1 }, lap = 300, gain = 40, count = 12,
		area = name, poly = box(x1, y1, x2, y2), beasts = beasts }
end
SKULL = area("Skull Rock", 50, 10, 60, 20, "3124:51,3098:63,3099:20,3100:10")
THUNDER = area("Thunder Ridge", 35, 15, 45, 30, "3121:30,3126:40,3127:5")
function skin(candidates, rank)
	if rank then stub.world.skillUp(393, rank, 150) end
	Polestar.RegisterGuide({ id = "test/skin", pack = "test", title = "Skinning", category = "Professions", minLevel = 1, maxLevel = 60, steps = {
		{ title = "Skin beasts until 300", goals = { { t = "skill", skill = "Skinning", skillLine = 393, level = 300, candidates = candidates } } },
		{ goals = { { t = "level", level = 60 } } },
	} })
	Polestar.Engine.SetGuide("test/skin")
	stub.advance(1.1)
end
function names()
	local out = {}
	for i, n in ipairs((Polestar.QoL.Buttons.TargetNames(nil, nil, true, true))) do out[i] = n end
	return out
end
"#;

fn run(script: &str) -> Vec<Value> {
	emitted(&RunAddon {
		stubs: vec!["stub_world.lua"],
		before: WORLD.into(),
		addons: vec![Addon::name("Polestar")],
		login: true,
		script: [TEST_PACK, TEST_SOURCE, r#"Polestar.Set("nav.travel", false)"#, SETUP, script].join("\n"),
		..Default::default()
	})
}

#[test]
fn skinning_the_target_button_lists_the_beasts_of_the_area_the_arrow_leads_to_most_first_those_the_skill_can_skin() {
	let out = run(r#"
		skin({ SKULL, THUNDER })
		local B = Polestar.QoL.Buttons
		emit(Polestar.Engine.AreaChoices(1, 1).list[1].name)
		local _, verbs = B.TargetNames(nil, nil, true, true)
		emit(names())
		emit(verbs[1])
		emit(PolestarTargetButton:GetAttribute("macrotext"))
	"#);
	assert_eq!(out[0], "Skull Rock", "the arrow leads to the area the player stands in");
	assert_eq!(
		out[1],
		json!(["Mottled Boar", "Scorpid Worker", "Dire Mottled Boar", "Elder Mottled Boar"]),
		"Skull Rock's beasts by count: the boars (63) before the workers (51), the dire ones (20) before the elders (10); Skinning 80 skins them all"
	);
	assert_eq!(out[2], "kill", "beasts to kill, never an NPC");
	let macro_text = out[3].as_str().unwrap_or_default();
	assert!(macro_text.contains("/targetexact Mottled Boar"), "the button itself targets them: {macro_text}");
}

#[test]
fn skinning_only_the_beasts_the_skill_can_skin_and_a_skill_up_brings_the_next_ones_in() {
	let out = run(r#"
		-- 3098 Mottled Boar (level 1: rank 1), 157 Goretusk (14: rank 40), 547 Great Goretusk (15: rank 50), 682
		-- Stranglethorn Tiger (32: rank 160): the node data's levels.
		local TALL = area("Tall Grass", 35, 65, 45, 75, "3098:30,682:20,547:10,157:5")
		skin({ TALL }, 45)
		emit(names())
		stub.world.skillUp(393, 50, 150)
		stub.runTimers()
		emit(names())
		stub.world.skillUp(393, 160, 300)
		stub.runTimers()
		emit(names())
	"#);
	assert_eq!(out[0], json!(["Mottled Boar", "Goretusk"]), "Skinning 45: the level 14 Goretusk asks 40, the level 15 one 50 and the level 32 tiger 160");
	assert_eq!(out[1], json!(["Mottled Boar", "Great Goretusk", "Goretusk"]), "a skill-up to 50 brings the level 15 one in, by count");
	assert_eq!(out[2], json!(["Mottled Boar", "Stranglethorn Tiger", "Great Goretusk", "Goretusk"]), "and 160 the level 32 tiger");
}

#[test]
fn skinning_picking_another_area_changes_the_names_and_a_mining_goal_names_none() {
	let out = run(r#"
		skin({ SKULL, THUNDER })
		local E = Polestar.Engine
		emit(names()[1])
		E.PickArea(1, 1, 2)
		stub.advance(0.6)
		stub.runTimers()
		emit({ E.AreaChoices(1, 1).list[1].name, names() })
		emit(PolestarTargetButton:GetAttribute("macrotext"))
		Polestar.RegisterGuide({ id = "test/mine", pack = "test", title = "Mining", category = "Professions", minLevel = 1, maxLevel = 60, steps = {
			{ title = "Mine until 50", goals = { { t = "skill", skill = "Mining", skillLine = 186, level = 50, candidates = { SKULL } } } },
		} })
		E.SetGuide("test/mine")
		stub.advance(1.1)
		emit({ #names(), E.AreaBeasts(1, 1) == nil })
	"#);
	assert_eq!(out[0], "Mottled Boar");
	assert_eq!(out[1], json!(["Thunder Ridge", ["Armored Scorpid", "Durotar Tiger", "Venomtail Scorpid"]]), "the picked area's beasts by count (40, 30, 5)");
	let macro_text = out[2].as_str().unwrap_or_default();
	assert!(macro_text.contains("/targetexact Armored Scorpid"), "the button follows the pick without a step change: {macro_text}");
	assert_eq!(out[3], json!([0, true]), "a Mining goal names no beast");
}

#[test]
fn skinning_a_leather_step_gathered_by_skinning_names_the_beasts_of_its_area_too() {
	let out = run(r#"
		Polestar.RegisterGuide({ id = "test/leather", pack = "test", title = "Leather", category = "Professions", minLevel = 1, maxLevel = 60, steps = {
			{ title = "Get 10 Light Leather", goals = { { t = "collect", item = 2318, itemName = "Light Leather", count = 10,
				gather = { rank = 1, skill = "Skinning", skillLine = 393 }, candidates = { SKULL, THUNDER } } } },
			{ goals = { { t = "level", level = 60 } } },
		} })
		Polestar.Engine.SetGuide("test/leather")
		stub.advance(1.1)
		emit(names())
	"#);
	assert_eq!(out[0], json!(["Mottled Boar", "Scorpid Worker", "Dire Mottled Boar", "Elder Mottled Boar"]), "the arrow's area's beasts, as on the skill step");
}
