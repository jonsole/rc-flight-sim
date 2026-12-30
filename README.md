# RC Flight Sim

A browser-based radio-control aeroplane simulator with **line-of-sight** and
**FPV** views. Pick your aircraft on the start screen or in the menu:

| Aircraft | Notes |
| --- | --- |
| **E-flite S.E.5a 900mm** (EFL10950 / EFL10975) | Foam BNF WWI biplane with AS3X+/SAFE. |
| **Buschtrottel ShockCub** | Thomas Buchwald's DIY 6 mm Depron bush plane, 900 mm: high wing, rounded tail. |
| **Buschtrottel Highlander** | Same airframe with an angular tail and square wing tips. |
| **Buschtrottel Agro** | Low wing with V-struts to the upper fuselage, full-span ailerons, black canopy block, low tailplane; orange and white; 8x4.5 three-blade prop. |
| **[FMS Super Cub 1300mm](https://fmshobby.com/products/fms-1300mm-pa-18-with-reflex-v3)** | Foam PA-18 bush plane, 1300 mm span, 1.45 kg, with working flaps (**Q**: up, half, full) and 120 mm balloon tyres. |
| **[FMS Super Cub on floats](https://fmshobby.com/products/1300mm-pa-18-float-set)** | The same plane on a pair of floats with water rudders, about 1.6 kg: starts on the water ([Float planes](#float-planes)). |
| **Flite Test Mighty Mini F-22** | Foam-board pusher jet, 508 mm: the prop spins in a slot in the middle of the diamond wing; elevons, canted fins, no rudder or wheels. Hand-launched. |
| **HobbyZone AeroScout S 2 1.1m** | Foam beginner trainer for club training: high wing with dihedral, pusher prop behind the cabin, tricycle gear with the nose wheel on the rudder. Starts in SAFE. |
| **[Arrows L-39 Albatros 50mm EDF](https://www.arrowshobby.com/products/arrows-50mm-l-39-edf-pnp-with-vector)** | 659 mm span, 808 mm long, 480 g. 11-blade fan on 3S 1300 mAh. Hand launch and belly landing. |
| **[Arrows Viper 50mm EDF](https://www.arrowshobby.com/products/arrows-50mm-viper-rc-airplanes-edf-pnp-w-vector)** | 773.5 mm span, 696 mm long. Estimated 450 g and 10.5 dm² wing. Upturned tips. |
| **[Arrows BAE Hawk 50mm EDF](https://www.arrowshobby.com/products/arrows-50mm-bae-hawk-edf-pnp-with-vector)** | 661.5 mm span, 725 mm long. About 475 g. Red Arrows colours and downward-angled tailplane. |
| **[Arrows T-33 50mm EDF](https://www.arrowshobby.com/products/arrows-50mm-t-33-edf-pnp-with-vector)** | 800.5 mm span, 750 mm long. About 495 g. Silver trainer with tip tanks. |
| **[Arrows Avanti 50mm EDF](https://www.arrowshobby.com/products/arrows-50mm-avanti-edf-pnp-with-vector)** | 640 mm span, 750 mm long. About 460 g. Swept wings and raised tailplane. |
| **[E-flite Habu SS 50mm EDF](https://www.horizonhobby.com/product/habu-ss-super-sport-50mm-edf-bnf-basic-with-as3x-and-safe-select/EFL02350.html)** | 700 mm span, 775 mm long, 577 g with a 3S 1300 mAh pack. 12-blade fan. |
| **[FMS Futura 64mm EDF](https://www.fmshobby.com/products/fms-64mm-futura-edf-jet)** | 900 mm span, 995 mm long, about 1150 g. 16 dm² wing and an 11-blade fan. Simulated with a 4S 2200 mAh pack. |
| **[E-flite Extra 300 3D 1.3m](https://rcvisions.com/products/extra-300-3d-1-3m-bnf-basic)** | Foam aerobat, 1308 mm span, 1.6 kg, with huge control surfaces and thrust twice its weight: big loops, slow rolls, knife edge, hovering. |
| **[Hangar 9 Ultra Stick 30cc](https://horizonhobby.com/product/ultra-stick-30cc-arf-81.5/HAN2365.html)** | Giant sport model with a petrol engine: 2.05 m span, 5.9 kg, 18x8 prop, flaps. Start it with E ([Petrol engine](#petrol-engine)). Give it a big field. |
| **Kestrel 3D 900** | Original 900 mm electric aerobat with a symmetrical wing, full-span ailerons and a large rudder. |
| **Multiplex EasyStar** | Elapor foam powered glider, 1.37 m: long high wing with curved-up tips, pusher Permax 400 behind the wing, rudder and elevator only (the roll stick works the rudder). Hand-launched, belly-landed. |

All five Arrows jets use a 3S 1300 mAh pack and an 11-blade 50 mm fan.
They have ailerons and elevator, a fixed fin and no landing gear.
Advance to full throttle for release. Leave room for the jet to build speed,
then ease back. Close the throttle for a belly landing. CG is measured aft of the leading edge.
The simulation uses 42.5 mm for the L-39, 80 mm for the Avanti and 65 mm for
the other three, midway through each published range. Hawk and T-33 masses
come from published wing area and loading. The Viper mass and area are
estimates. Outlines and paint approximate the linked product photos.
Flight performance, trim and throws are estimates.
The simulator's standard assists are available in place of the Vector gyro.

The Habu and Futura take off from the runway with steerable
nose wheels. Allow time for the fan to spool up. The controls need airspeed
to work, as the exhaust clears the tail. Gear stays down and flaps stay up.
The linked specifications supply the dimensions, flying weights and fan
sizes. The meshes and paint are approximations. Wing sections, inertia,
control throws, structural limits, thrust and drag are estimates. The fan
uses the simulator’s RPM and airspeed curve with an estimated exit speed.
Flight behaviour has not been validated against telemetry.

The Buschtrottels are set up as built here: AT2308 1450Kv,
3S 1350 mAh with an 8x6 prop (Agro: 8x4.5 three-blade), ~450 g, KFm2 wing,
100 mm foam wheels on springy wire legs,
and a rudder-linked tail wheel.
Plan figures: ~900 mm span, ~22 dm² wing (19.8 g/dm² published loading).

The Super Cub (`src/aircraft/supercub.js`) uses the size, weight, power system,
CG and high-rate throws in FMS's manual, with its outline measured off their
side and top photographs. The flaps take 1.6 s over their full 40° and have
some down elevator mixed in, as you would set on a transmitter, so the nose
stays put. Full flap adds lift and a lot of drag: a shorter take-off run and a
slower, steeper approach, stalling at about 7.0 m/s instead of 7.7. Its thrust, and how that fades with speed, follow
APC's published figures for the 11x7E (`motor.advance`; the other models'
thrust falls in a straight line to their pitch speed). The manual gives no
flap angle or stall speed; those, the inertia and the wing section are
estimates. The markings are our own.

The Ultra Stick (`src/aircraft/stick.js`) uses the published size, wing area,
weight range, balance range and high-rate throws of Hangar 9's HAN2365, and its
engine the DLE-30's idle speed and static pull. The outline is measured off a
photograph. Full-throttle rpm (7300 on an 18x8) and torque, the inertia, drag,
tail setting and tank size are estimates. It flies level at about 30% throttle
and stalls at about 9 m/s. Its nearly flat wing holds a bank. The colours and
markings are our own.

The Extra 300 (`src/aircraft/extra.js`) uses the size, weight, power system, CG
and high-rate throws in E-flite's manual (EFL115500), and its outline is measured
off the manual's drawings. Thrust (33 N) and current (58 A) are where APC's
figures for the 13x6.5E meet a 910Kv motor on 4S, taken down a little for the
wooden prop. It flies level at about half throttle, rolls at about 450° a
second, eases out of a released bank only slowly (30° is still about 18° ten
seconds later), holds knife edge on about half rudder, and hovers at two thirds
throttle. Inertia, the wing section, its drag and the tail setting are estimates.
The markings are our own.

The Mini F-22 (`src/aircraft/f22.js`) is traced off the FT plan sheets: 508 mm
span, 667 mm long, 14.2 dm², 211 g all up, 3S 800 mAh. This one has a 2204
2600Kv with a 5x4.5 five-blade prop (the plan's 2300Kv and 6x4.5 is slower). The flat wing makes lift only from its angle
of attack, so the elevons are trimmed with the plan's 8° of reflex, and the CG
is at the plan's marks on the wing. The fuselage follows a printed front
section (F22_Fuselage_FRONT_Rev03): a nose fairing ahead of the wing that runs
into the canopy, and a 41 mm box hanging under the wing. Elevons: 25° each way. Hands-off it
flies level at a bit over half throttle (~50 km/h); it climbs with more.
At the stall the elevons sit in the wing's dead air and lose most of their
bite, and it falls off on the left wing. Thrust and inertia are estimates.
There is no landing gear: with *Start position: On the runway* the pilot holds
it at the flight line (your pilot position) and throws it once the throttle
passes 60%. Land it on its belly (the belly pan and side plates under the
wing) with the motor off, since the prop hangs below the wing.

Let go of the elevator and every model settles by itself: a steady climb at
full throttle, and a slow easing out of a power-off dive, without zooming up
into a stall. The body turning the nose up as the angle of attack grows
(Munk's moment, `bodyVolume`) works against the tail, as on a real one, and the
tail's angle sets the speed each is trimmed for. The Mini F-22 has nearly three
times its weight in thrust: at full throttle it goes straight up, so hold it down.

The EasyStar (`src/aircraft/easystar.js`) is the original Multiplex one:
1370 mm span, 24 dm² wing, ~680 g, Permax 400 on 7-cell NiMH (8.4 V, modelled
as a 2S pack) with a 5x4 pusher prop. Its wing, tail and prop positions are
measured off the Blender model (`multiplex-easystar.glb`, origin at the CG).
It has no ailerons: the roll stick and the rudder stick both work the rudder,
and the curved-up wing tips turn yaw into bank. No gyro on the real one, so it
starts with assist off. Thrust, rpm, drag and inertia are estimates, set so it
trims at about 8 m/s at half throttle, climbs at about 1.7 m/s at full power,
and glides at about 9:1.

The AeroScout (`src/aircraft/aeroscout.js`) is set up for club beginners. It
starts with SAFE on (bank and pitch limited, wings level themselves when
the sticks are let go); G switches to AS3X or off, like the real model's
Beginner / Experienced modes. Published figures used: ~1095 mm span, ~870 mm
long, 2306 2250Kv on 3S 2200 mAh, CG 75 mm behind the wing's leading edge at
the root. The planform (~20 dm²), the prop (6x4 assumed), thrust, weight
(~850 g) and drag are estimates, set so it flies level at about 55% throttle
(~11 m/s) and climbs at full power (about 1.1:1 thrust to weight), as the
manual describes, stalls gently at about 7 m/s, and loops from level flight
at full power (with SAFE off or on AS3X: SAFE's pitch limit stops a loop). With SAFE off it
doesn't level itself: a bank stays where you leave it, and the rudder turns
it mostly flat. It sits level on its wheels, steers on the ground with the
rudder (nose wheel), and takes off hands-off at full power. Its prop has square
(bullnose) tips, drawn that way, and like the real one it is loud: square tips
buzz harder and harsher than tapered ones, and the pusher prop chops through
the wing's wake for a rasping note (*Blade tips* in the Tuning tab's
Propeller group changes it on any model; the sound is made in `src/audio/engine.js`). The 3D model,
`src/aircraft/models/hobbyzone-aeroscout.glb`, was made in Blender: textured
in the real one's printed scheme, with a removable black canopy (it comes off
in a crash). Edit it in Blender as below. The manual says
to use 70% low rates when learning: set the rates to 0.7 under
*Menu → Transmitter → Expo & rates*.

It runs in any modern browser (Chrome or Edge recommended on Windows). There is
nothing to install for flying: the build is a static website.

On a desktop, the start screen shows the selected aircraft turning slowly
(`src/ui/preview.js`); phones, tablets and small windows leave it out for room.

**Play online:** https://jonsole.github.io/rc-flight-sim/

## Quick start

```bash
npm install
npm run dev        # open the printed http://localhost:5173 link
```

To produce a static build you can open from any web server:

```bash
npm run build      # output in dist/
npm run preview
```

## Wind arrows

Press **U** or select **Weather → Wind → Moving wind arrows**. The setting
starts off and is saved in your browser. Arrows drift with the local air
around the aircraft you are watching. Longer arrows show faster flow.
Look for air rising in front of trees and tumbling behind them.

**Arrow range** sets the distance either side of the aircraft. Choose
Close (18 m) for an approach, Local (36 m, the default) for circuits or
Field (120 m) for a wider view. **Arrow density** sets a budget of 120,
360 or 720 arrows. Sparse saves rendering work. Dense helps fill a wide
view. These controls only affect the display.

The wind model blends neighbouring cells on a 5 m grid. Trees and solid
buildings shelter the air behind them. Near the ground the flow can curl
back towards the obstacle. Smaller gusts in this wake can affect one wing
more than the other. The wind slows more over rough grass than over the
runway. These are approximations, especially around small sheds.

Blue shows smooth air. The colour shifts through cyan to amber at 1.5 m/s
and red at 3 m/s of gust and eddy motion. **WIND** on the HUD gives total
air movement at the model in m/s. **GUST** gives the instantaneous strength
of the gusts and eddies there, excluding steady wind, slope lift and thermals.

## Soaring

Under **Weather → Soaring**, both lift options start off. Try the EasyStar
with wind speed at zero and **Thermals** at 4 m/s. Start in the air, cut
power and circle near the start. **AIR** shows vertical air movement in m/s.
**V/S** shows your climb or descent. Weak lift can slow a descent even
when the aircraft is still losing height.

Thermals widen and lean downwind with height. Expect sink around the core.
For **Slope lift**, set a wind blowing uphill and fly parallel to the ridge
on its windward side. Expect sinking air behind the ridge.

## Aerobatics

Under **Flying → Aerobatics**, **Wing overstress damage** starts on for
your aircraft. Switch it off to practise without bending or breaking
wings from aerodynamic loads. The wings take full elevator up to about a
quarter over top level speed; pulling hard out of a faster dive can bend or
break them. Impact damage still applies. **Show G and
wing loads** starts off and works independently with the HUD on (H).

- **G** measures acceleration felt along the aircraft's up axis. Expect
  about +1 G in level flight, zero in free fall and negative G in a push.
- **PK** keeps the largest airborne reading by magnitude, including its
  sign, until reset. Ground contact does not contribute to the peak.
- **L** and **R** show the bending moment at each wing root as a percentage
  of its estimated limit. Amber starts at 80% and red at 100%. Beyond
  100% the wing bends permanently and loses performance. At 150% it
  breaks away. Reset repairs the model and clears the peak.

The simulation sums each panel's body-up force multiplied by its distance
from the centreline. It smooths G and wing moments over 40 ms. Uneven
lift, rolling and gusts can put more load on one wing. Added weight does
not strengthen the spar. These estimates are for the simulator only.

| Aircraft | Positive limit | Negative limit |
| --- | ---: | ---: |
| EasyStar | 5.5 | −3.9 |
| AeroScout | 8.5 | −6.6 |
| S.E.5a | 8 | −5.1 |
| F-22 | 13 | −8.7 |
| Buschtrottel variants | 11 | −8.6 |
| Arrows jets, Habu SS and Futura (estimated) | 14 | −13 |
| Super Cub (wheels or floats) | 11 | −9.6 |
| Extra 300 | 14 | −13 |
| Ultra Stick | 13 | −11 |
| Kestrel | 12 | −10 |

The table uses multiples of the stock model's estimated 1 G wing-root
moment. The G reading at the fuselage can differ from these values.

Select **Kestrel 3D 900** for a purpose-built aerobatic model. Its estimated
480 g flying weight and 10.2 N static thrust give it the power to climb
vertically. Start around 70% throttle for level flight and use small stick
movements at first. The coral upper wings and striped undersides help you
track rolls. The model is fictional and its performance is simulated.

To try a **powered flat spin** in the simulator, take the Kestrel high in
calm air with assists off and full rates. From level flight near 12 m/s,
close the throttle and ease in full up elevator over three seconds. Hold it,
add full rudder and bring power to half with ailerons centred. For recovery,
cut power and centre the controls. Let the rotation stop and airspeed build
before gently pulling out of the dive. Leave plenty of height.

Under **Tuning → Controls**, **Extra elevator expo** softens the Kestrel's
response near centre while keeping full elevator travel for aerobatics.
It applies after your transmitter settings. **Throttle to elevator** is
available on all models and defaults to zero. To reduce pull-up in a
powered dive, try −2% on the Kestrel. The mix increases linearly from
zero at cruise throttle to your chosen value at full power. It also
affects powered climbs and takeoffs. SAFE handles pitch automatically
and ignores both settings.

Press **B** in flight to start or stop a white smoke trail. The smoke drifts
with the wind, billows out and thins away over about 14 seconds. It is visible
locally only.
You can also toggle it under **Flying → Aerobatics** or assign a button in
**Transmitter**.

**Extra propeller effects** in the same Flying menu adds gyroscopic reaction,
P-factor and spiralling propwash to your aircraft. Try a powered climb and
a tight pull-up with flight assist off. The propeller inertia, asymmetric
loading and swirl are estimates. Both options default to off.

## Petrol engine

The Ultra Stick has a 30 cc two-stroke instead of an electric motor.

- **Start it** with **E** (or the ENGINE button on a phone, or a transmitter
  switch): on the ground, throttle down. The same again stops it. After **R** it
  stays running if it was running.
- **Ticking over** at 1650 rpm it still pulls a little. It's held for you until you
  open the throttle; after that it can creep forward on smooth ground.
- **Throttle:** it takes a second or two to pick up, hesitates if you slam it
  open, and only slows gradually when you close it.
- **Fuel:** a 470 ml tank, about 20 minutes flat out and far longer throttled
  back. The model gets lighter as it burns. The display shows fuel and rpm
  instead of volts and amps, and LAND SOON at a fifth of a tank.
- **It stops** when the tank is dry, the prop breaks or it goes in the water. It
  can't be started again in the air: glide down, at 13 m/s or so.

In the code: `src/sim/petrol.js` turns the crankshaft by its firing against the
prop and friction, with how much air the carburettor lets in deciding how hard it
fires; the idle speed, the pick-up and the fuel used all come from that.
`src/audio/twoStroke.js` makes its sound, one bang from the exhaust a turn. Any
aircraft with an `engine` in its flight model gets both.

## Battery and landing

The motor responds to voltage under load. The flight display shows **LAND SOON**
at 20% charge remaining. At 5%, **POWER LIMITED** means motor power is tapering
off. At empty, **MOTOR OFF** means you can still steer and glide to a landing.
Resetting the aircraft gives you a fresh pack. These thresholds approximate
a soft cutoff and apply to all models.

## Hosting on GitHub Pages

`.github/workflows/pages.yml` publishes one Pages site with two channels:

| URL | Branch |
| --- | --- |
| https://jonsole.github.io/rc-flight-sim/ | `main` (live) |
| https://jonsole.github.io/rc-flight-sim/dev/ | development branch (badged "DEV") |

A push to either branch tests, builds and republishes both. If the dev build
fails, the live site is still published. One-time setup: **Settings → Pages →
Source: GitHub Actions**, and allow both branches under **Settings →
Environments → github-pages → Deployment branches**.

Releasing: merge the dev branch into `main` with a merge commit
(`git merge --no-ff`). Pages ignores a second deployment of a commit it has
already deployed, so fast-forwarding `main` to a commit the dev branch already
published leaves the live page on the older build.

## Float planes

Pick the **FMS Super Cub on floats** and it starts on the water, with you on
the shore: the lake at the Country Flying Club, the big lake west of Barrack
Field, the long one south of High School Field, the Drau at the Austrian
Valley, or off the beach by the bridge at Lake Bohinj. The Ski Resort has no water: there it slides on the snow or grass.

Moving floats leave ripples on both lakes and rivers. The waves spread, drift with the current and fade after liftoff. They affect the reflections only.
Planes' shadows fall on the water too, broken up by the ripples.

- **Taxi** at about a fifth throttle, steering with the rudder (it turns the
  water rudders too). Let go and it turns into the wind by itself.
- **Take off** into the wind: stick back at first to keep the bows up, ease
  forward as it climbs onto the step and speeds up, then a little back again
  to lift off. Stick forward at full power and it noses in.
- **Land** slowly and slightly nose up. A drop of more than about 4 m/s
  breaks the floats off, and a strong wind on its side can blow it over.

### Ice

The lakes and rivers partly freeze in winter (`src/sim/ice.js`). Ice grows out
from the banks from mid December, reaches furthest from mid January to late
February and is gone by late March. The middle of a lake stays open, and so
does the water where float planes start and where Lake Bohinj runs out into its
river. Rivers only get a shelf along each bank, narrowest where they run fast.

You can land, roll and slide on it, with very little grip; lying snow gives a
bit more. Wheels and floats leave tracks where there's snow on it, and none on
bare ice. Past the edge it's open water. Set *Weather → Snow and ice → Ice on
the water* to *Deep winter* for the most ice at any time of year, or *Off*.

**How it works** (`src/sim/hydro.js`): each float is cut into 14 slices. Each
slice has the buoyancy of the water it moves aside, planing lift from its
speed and angle (after Savitsky's planing hull figures), skin friction, and
its sides' grip on the water. Behind the step the water is left in a trough,
so the plane can rotate and unstick. Wind raises small waves
(JONSWAP, for 100 m of water), and a river carries the plane downstream:
its speed comes from how steeply it falls, how wide it is and how much water it
carries (Manning's formula; `discharge` in `src/sim/location.js` is an estimate).
The lakes and ponds at Barrack Field and High School Field have rounded, muddy
banks and shallows you can see into (`src/sim/ponds.js`: their mapped outlines,
with the same bed and bank for floats, wheels and drawing).

The Drau runs at about 2 m/s, Lake Bohinj's river at 1 to nearly 4, standing in
waves where it's fast. Slack by the banks. `src/sim/water.js` says where the water is. Any other
plane that comes down in water floats, drags to a stop and drowns its motor.
FMS sells a float set for this model but publishes no sizes, so the floats'
size and weight are estimates.

## Tuning the aircraft

*Menu → Tuning* shows the flight settings of the model you're flying, with
its defaults: all-up weight and CG position; static thrust, prop pitch
speed, motor torque, down- and right-thrust; the propeller
(diameter, pitch, blades, tapered or square tips: shown on the 3D model too;
square tips are much louder), the electric motor
(Kv, winding resistance) and the battery (cells, capacity, internal
resistance): the static full-throttle rpm, current, thrust and pitch speed are
worked out from them, a bigger pack weighs more, and thrust fades as the
battery drains; the layout (thrust
line height and tailplane height relative to the wing, tail arm, tailplane
incidence); wing and tail drag, body drag; aileron, elevator and rudder throws; effective dihedral.
Changes apply when you let go of a slider, in flight too, and are saved in
your browser per model (↺ puts one back, *Reset all* the lot). *Export*
saves them to a file (send it in to have them built into the model) and
*Import* loads one.

**View → Screen → Control surface airspeed** shows effective airspeed
in m/s for ailerons (AIL) or elevons (EVN) from left to right, elevator
(EL) and rudder (RU) where fitted. Each reading comes from the average
dynamic pressure across that control, weighted by panel area. Rotation,
local wind, propwash and wake losses can all change the reading. Wing
downwash also changes the tail's angle of attack. EDF exhaust is assumed
to clear the controls.

**LOAD** shows the most heavily loaded servo as a percentage of its
estimated holding torque. High loads slow movement and can push a surface
back towards neutral. **Tuning → Controls** adjusts servo torque and
unloaded travel time. Servo specifications and hinge moments are estimates.

**Tuning → Battery → Battery shift** moves the pack forward (+) or aft (−)
in millimetres. The balance display previews the resulting CG relative to
the wing root leading edge. The simulation estimates pack mass from cell
count and capacity and assumes the unshifted pack sits at the base CG
set under **Weight**. Check the actual balance on a real model.

All five Arrows 50 mm jets offer a **4S 1400 mAh** preset alongside the
default **3S 1300 mAh** pack. Selecting a pack changes only cell count and
capacity for that aircraft. Other tuning stays in place. The 4S option
comes from a pilot-reported L-39 setup with the original motor and ESC.
Current and thrust are simulation estimates. Check the manufacturer's
specifications before using a different battery in a real aircraft.

On the Arrows jets, Habu SS and Futura, open *Tuning → Battery* to adjust the
cell count, capacity and internal resistance per cell. *Electric motor*
adjusts Kv and winding resistance. The fan stays fixed. The simulation
estimates its load from the stock RPM and current, then scales thrust with
RPM squared and fan exit speed with RPM. Increasing capacity adds mass
and runtime at the same cell count and resistance. The runtime estimate
uses 80% of the pack. A warning flags estimated current above the stock
ESC rating. The simulator does not enforce the limit or check voltage
compatibility, fan RPM limits, heat or battery fit.

**Menu → View → Screen → Motor and ESC telemetry** adds rotor RPM, current
and estimated motor and ESC temperatures to the HUD. Amber indicates
current above the model's configured ESC rating, where available.
The two thermal estimates start at 20 °C on reset and use estimated electrical
losses and airflow cooling. They do not trigger automatic power reduction.
Real hardware temperatures and safe battery configurations require testing.

## Insect-net challenge

*Menu → Challenges → Insect net tow* ties a fine insect-sampling net
on a cord tied on under the model, below its CG. The net starts folded (on the grass behind
the model, or trailing if you start in the air) and opens in the airflow;
open, it drags hard. Climb to the sampling height (40 m, ±10), then fly
three figure-of-8 circuits over the field: through the start gate where the
two loops meet, round one loop, back through the middle and round the other
the opposite way. Directions at the top of the screen say whether to climb
or descend, which way to turn and which gate is next; the next gate is lit
yellow and marked on screen, and the course is drawn as a dashed line.
Gates only count at the sampling height. The net catches the insects
drifting up there on the way round (the count is shown), and the clock runs
from the start gate. The course is laid out over the most open part of the
field, like the other challenges (`src/game/netTow.js`).

The difficulty is the net's size: its drag at 10 m/s is 24% (easy), 44%
(normal) or 70% (hard) of the model's static thrust, so each difficulty asks
about as much of every model. Trees snag the net, and a hard enough pull
snaps the cord. Best times are kept with the other challenges'. While the
challenge is on, *Menu → Tuning* has an *Insect net* group: net size, drag
factor and cord length, per model and difficulty (best times only count with
the standard net). The net's bag is drawn as soft fabric
(`src/view/netCloth.js`): it billows and flutters in the airflow, swings
about behind, and crumples in a heap when dropped. The course's height, loop size and number of circuits
are `COURSE` in `src/sim/net.js`; the drawing is in `src/view/netView.js`.

## Links

The address shows what you're flying, so it can be bookmarked or shared:
`?field=waterbeach&plane=multiplex-easystar&challenge=net&level=hard` opens
Barrack Field with the EasyStar set up for the insect net tow on hard. It
follows along as you change the plane, the challenge or its difficulty
(`&minutes=` too for the balloon burst's time limit). `plane` is the
aircraft's id (`src/aircraft/index.js`), `challenge` one of `run` (the field's own), `hoops`,
`balloons`, `limbo`, `pylons`, `streamers`, `spot` (spot landing) or `net`, and `level`
`easy`, `normal` or `hard`; anything not recognised falls back to the
default. A multiplayer invite (`room=`) can be added to the same link.

## Flying fields

Pick the field on the start screen or under *Menu → Flying → Flying field*
(changing it reloads the page; `?field=waterbeach` in the URL opens Barrack Field).
Use **Launch site** below the field picker before pressing **Fly**, or in **Menu → Flying**.
The simulator remembers the last site at each field. Switching sites moves the pilot and resets the aircraft.
Alternate starts face along the chosen lane regardless of wind. Float planes use the water where available.
A link can specify a site, for example `?field=home&launch=lakeside`.

| Field | Default | Alternatives |
|---|---|---|
| Barrack Field | Cricket pitch | South playing field, Tree avenue |
| Country Flying Club | Club runway | Lakeside meadow, West treeline |
| High School Field | Central trees | West playing field, East playing field |
| Austrian Valley Flying Club | Club flight line | North runway end, South runway end |
| Ski Resort | Silver Jet gondola | Forest clearing, Chalet meadow |
| Lake Bohinj · Slovenia | Stara Fužina, by the lake | River meadow by the bridge, Ribčev Laz meadow |

Barrack Field is the default.

| Field | Notes |
| --- | --- |
| **Country Flying Club** | Made up: a mown field in rolling country, with a lake (reeds, a wooden jetty). `?field=home`. |
| **Barrack Field** | The real field at Waterbeach, Cambridgeshire: the cricket pitch is the runway, with the grass mown about 32 m round it, and you stand 10 m south of it. 2 × 2 km of scenery around it is built from Environment Agency 1 m LIDAR (ground, ~5000 trees at their measured heights and crown sizes, hedges, building heights) and OpenStreetMap (building outlines, roads, paths, water, gardens, farmland), touched up from what's there now: bigger trees, the chain-link and temporary fences, demolished buildings left out. The ground's colours come from a June 2026 satellite picture sharpened by the laser scan, and go on for 7 km each way. Roads, footways, the railway, fen drains, ponds, the lake, power lines, the sewage works' tanks and the barracks' steel water tower stand where they really are, and are solid. |
| **High School Field** | The sports field at Impington Village College, Cambridgeshire, made the same way: with the guided busway, pitch markings, tennis courts, pylons, Cawcutts Lake and Impington Mill. `?field=impington`. |
| **Austrian Valley Flying Club** | The Hotel Glocknerhof's model airfield at Berg im Drautal, Carinthia (Austria), in the Drau valley under the hotel: a 200 m mown grass runway running roughly north-south between the access road and a maize field, the pits behind a 5 m safety net, the big green and white pyramid tent, cars along the road. You stand at the net near the north end, facing east. 2 × 2 km round it from the BEV's 1 m laser-scan heights (ground, ~5000 trees, conifers told from broadleaves by how dark they are from above, building heights), coloured from basemap.at aerial photos, with OpenStreetMap building outlines; and 14 × 14 km of the mountains round the valley (up to ~2500 m) from the same heights every 32 m, coloured from the aerial photos. The roads, farm tracks and railway are surfaces of their own (asphalt with its paint and repairs, gravel, ballast and rails, masts and wires), following OpenStreetMap, and the Drau flows past south of the field in its own channel: glacier water with ripples carried on the current, reflections, foam and boulders along the banks. `?field=glocknerhof`. |
| **Ski Resort** | [The slopes at the top of the Silver Jet](https://jonsole.github.io/rc-flight-sim/dev/?field=reiteralm), the main gondola of the Reiteralm ski area above Schladming, at 1362 m, facing north over the Enns valley to the Dachstein. The strip lies just below the top station with the gondola passing on your left; hand-launch models point downhill. The seasons are real: groomed pistes, skiers and running lifts from about late November to mid-April, a mown alpine meadow in the summer (*Weather → Snow → Off* for bare ground whatever the date). The separate 30 m start and saved positions also work. |
| **Lake Bohinj · Slovenia** | [The eastern end of the real lake](https://jonsole.github.io/rc-flight-sim/dev/?field=bohinj), from laser scans: its shoreline and piers, both rivers, the villages of Ribčev Laz and Stara Fužina, every wood and the Julian Alps behind. Take off from the hay meadows at Stara Fužina straight out over the lake, or from the river meadow by the church, then go round over the water and fly through either arch of Janezov most (about 4 m of clearance at the crown). The church is measured from the scan too. The mown strips are fictional. |

On *Medium* and *High* graphics the stones in Bohinj's shallows waver as the
ripples bend the light, with the sun dancing on them (`src/world/shallows.js`;
the idea came from [wobble-fx](https://github.com/dxu/wobble-fx)).

Bohinj is baked by `python3 tools/bake_bohinj.py <cache folder>` (`pip install numpy scipy pillow
rasterio pyproj laspy[lazrs] shapely tifffile`; about 2 GB of downloads) into
`src/locations/bohinj.json`: heights, trees, bushes and roofs from the [laser scan of
Slovenia](https://gis.arso.gov.si/evode/) (© Slovenian Environment Agency, ARSO), mountains from the
Copernicus DEM GLO-30, colours from Copernicus Sentinel-2 (June 2025, and April 2025 to tell
evergreens from beech), and the shoreline, rivers, roads and buildings from [©
OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL). The site is turned 7°
so that the old bridge runs along z. The bridge's arches and the church's details are drawn from
photos: [Janezov most](https://commons.wikimedia.org/wiki/Category:Janez%27s_bridge) and [St John
the Baptist](https://www.bohinj.si/en/church-of-st-john-the-baptist/).


In **Flying → Launch site**, choose the Silver Jet gondola, the [forest clearing](https://jonsole.github.io/rc-flight-sim/dev/?field=reiteralm&launch=forest&plane=buschtrottel-shockcub) or the [chalet meadow](https://jonsole.github.io/rc-flight-sim/dev/?field=reiteralm&launch=meadow&plane=buschtrottel-highlander).
The two extra strips are fictional. Blue and white poles mark the near end and middle, orange and white the far end.
The forest strip is 32 m long with a gap to the left halfway down and another to the right at the far end. The meadow gives you 56 m.
Selecting a site moves the pilot and restarts the aircraft. You can fly between all three without reloading.

The Ski Resort (Reiteralm) covers 30.72 × 30.72 km, with the terrain grid 8 m near the field and
coarser further out. Within 1.6 km everything is from the Austrian survey's
(BEV) 1 m laser scan: the ground, its fine shape in the light, 15,000 trees at
their measured heights, and the buildings' heights. The lifts, with their
towers, the pistes and the building outlines are where OpenStreetMap has them;
the strip itself is levelled into the slope and fictional. Towers, stations and
cables are collision objects. Cabins, chairs, skiers, piste poles, snow lances,
signs and netting are visual details. The grooming, the scraped streaks skiers
leave and the banks along the edges follow each piste (`src/world/pisteSnow.js`);
the snow's lumps come from a scan, "Snow 03" from [Poly Haven](https://polyhaven.com)
(CC0: `src/world/snowRelief.js`). The lifts are drawn by `src/world/lifts.js`.
In summer the slopes are alpine meadow (`src/world/alpine.js`: lush and dry
turf, dwarf heath, cattle steps, boulders and alpenrose), and the forest tracks,
roads and bike trails are OpenStreetMap's, one of them traced from the photo.

To rebake, run `python3 tools/bake_reiteralm.py /tmp/reiteralm-data` with
NumPy, SciPy, Pillow, pyproj, tifffile and imagecodecs installed (about ten
minutes). The bake uses the BEV's [terrain and surface models](https://data.bev.gv.at/)
(CC BY 4.0), [Mapzen elevation
tiles](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) for the
mountains beyond, adapted [basemap.at](https://basemap.at/) aerial colours
([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)) and
[© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)
for runs, lifts and building footprints. `python3 tools/bake_tracks.py reiteralm --osm <extract.osm>`
then adds the tracks. The derived map
data is available in `src/locations/reiteralm.json` under
[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).

Other real fields are baked by `tools/bake_location.py` into `src/locations/<id>.json`
(about 2.6 MB), so nothing is fetched at run time and no API key is needed:

```bash
pip install numpy scipy pyproj tifffile pillow imagecodecs
python3 tools/bake_location.py waterbeach --cache /tmp/waterbeach-data
```

To add a field in England, add it to `SITES` in the script (the OSGB
easting/northing where the pilot stands) and its layout (runway and its
heading, mown areas, pilot box, fences, trees grown since the survey) to
`src/sim/location.js`.

Then add the real colours, roads, water, power lines and landmarks (once, to a
freshly baked file; it also needs `rasterio`):

```bash
python3 tools/bake_england.py waterbeach --cache /tmp/waterbeach-data
```

There are no open aerial photos of these fields, so it makes one: colours from
a clear Sentinel-2 picture (10 m a pixel), sharpened to 1 m by the brightness of
the Environment Agency's laser scan and by what OpenStreetMap says is there.

Austrian fields (`source: 'bev'`, `tools/bev.py`) take the pilot's
latitude and longitude instead, and read the BEV's ALS DTM and DSM (CC BY 4.0)
straight from its 6 GB files over HTTP, only the parts they need (a few
hundred MB the first time, kept in the cache folder). They are laid out in a
local frame with true north up. With `far_half` and `far_cell` they also bake
the mountains round about (`far`, `farGround`), which the terrain then covers
instead of fading into made-up country. Then add the roads, railway and river
(it also paints them out of the photo):

```bash
python3 tools/bake_routes.py glocknerhof --cache /tmp/glocknerhof-data
```

Players in multiplayer only meet others at the same
field.

### After dark

Set *Weather → Time → Time of day* after sunset and the lights come on: street
lamps through the villages (they're solid, so mind them), windows, the lift
stations, Bohinj's church and the clubhouse's outside light. Most windows are
lit in the evening and few in the small hours. At the Ski Resort, floodlights
light five runs while there's snow for skiing, and the gondolas' cabins are
lit. Piste groomers work two of the closed runs with their headlights on
(`src/world/groomers.js`; they aren't solid), and skiers keep to the lit runs.
Towns further off show as points of light.

The stars are the real ones (`src/world/nightSky.js`): the 8,400 you can see
without a telescope, from the Yale Bright Star Catalogue, with their own
brightness and colour, where they stand over that field on that night of this
year and at that time. So are Mercury, Venus, Mars, Jupiter and Saturn, worked
out from their orbits, and the Milky Way, from NASA's Deep Star Maps
(NASA/Goddard Scientific Visualization Studio; Gaia DR2: ESA/Gaia/DPAC). The
brightest come out first at dusk, stars low down are dimmer and twinkle more,
and the faintest show only at the darker mountain fields. `tools/bake_stars.py`
makes the star list and the Milky Way's picture.

The moon is real too (`src/world/moon.js`): it rises and sets when it should,
lit as it is that night, the right way round, and it's up by day as well. A full
moon lights the ground and drowns the faint stars; with no moon the night is dark
and the Milky Way at its best. The *Time of year* slider shows the phase. For light to
fly by on any night, set *Weather → Time → Moon* to *Always full*. Its face is
from NASA's CGI Moon Kit (NASA/Goddard Scientific Visualization Studio, Lunar
Reconnaissance Orbiter).

Lamps are placed along the mapped roads where there are houses, clear of where
planes take off and land (`src/sim/lamps.js`), so they aren't where each real
lamp stands. Their light is worked out once, seen from above, and added to
whatever is under it, so it costs the same however many there are
(`src/world/nightLights.js`). The outlines of the towns come from OpenStreetMap
(`tools/bake_towns.py`).

### Scenery editor

Press **E** to fix up a field (it isn't in the menu): fly
around with W A S D, Q / E (down / up), Shift (faster), right-drag to look
and the wheel to zoom. Click a tree, bush, building, fence or the windsock to
select it, drag its arrows to move it, and set its size or type in the
panel (Delete removes it); *+ Tree* and *+ Bush* plant where you click,
*+ Hedge* plants a bush every 2.5 m and *+ Fence* draws a fence through the
points you click (Enter finishes); *Flight line* is the line pilots stand
along (click its two ends: you stand at its middle, plus your own pilot
position setting) and *Windsock* puts the windsock where you click. Ctrl+Z undoes. Every change
also changes what you fly into. Edits are saved in your browser for that
field; *Export* saves them to a file (send it in to have them built into
the field for everyone) and *Import* loads one. With Google photorealistic
scenery on, its tiles can be shown under your edits; when flying, Google's
tiles replace the ground and buildings and the trees, hedges and fences
(yours included) are drawn on top.

If the picture is jerky, lower *Menu → View → Graphics*: quality (Low /
Medium / High: how detailed the trees are and how far out, screen
resolution, shadow sharpness) and scenery distance. Both are on the start
screen too.

The same group has a **Frame rate limit** and **Vsync**. With vsync on (the
default) the frame rate can't pass the screen's refresh rate. A limit saves
battery and heat. With vsync off the game draws as fast as it can, up to the
limit; the browser still shows at most one frame a refresh, so nothing tears.

**Lower the sharpness when needed to keep it smooth** (on by default) draws
fewer pixels while the graphics card can't manage 50 frames a second (or your
limit), and goes back up when it can (`src/view/sharpness.js`). It leaves the
picture alone when the processor is what's slow, or when fewer pixels don't help.

Solid things are drawn nearest first (`src/world/layers.js`): hills' depth,
trees by distance, everything else, the ground, then the sky. The graphics
card then skips the pixels hidden behind them.

*Menu → Debug* shows where the time goes: the frame rate, the processor's and
graphics card's time, and draws and triangles for each part of the scenery
(card times need Chrome or Edge, and not every phone gives them). *Copy
results* copies the last ten seconds as text, with the longest frames and what
was done in each. *Colour the levels of detail*
paints detailed trees, plain ones and flat pictures different colours.
*Show position* puts the field, the plane's and camera's positions (metres east
and south) and the spot in the middle of the view on the screen, to report
problems by; tap it to copy it. *Move the view by hand* stops everything and
lets you take the camera anywhere (drag to look, hold the buttons or W A S D,
Q and E to move, *Hide buttons* or H for a clean picture, Esc to fly on).

Leafy trees and bushes switch to distant pictures according to crown size,
camera height and zoom. Small hedges switch sooner than mature trees.
Zooming in restores detail up to the range set by graphics quality.
Detail reaches a quarter further round the plane you're watching, and less far
towards the edges of the view. As a tree changes, its picture is blended away
over the solid leafy tree, over about a second and a half.
Bushes' pictures are matched to their leafy models in brightness and height, and
bushes the scan found hanging over a river or lake stand back on its bank, so
the change doesn't show against the water.
The change is visual only. Collisions and wind still use the full scenery.

The ground gets simpler further off too (`src/world/groundLevels.js`): it is cut
into tiles, each drawn with the fewest triangles that keep it within a fraction
of a pixel of its real shape (a pixel or two on Low). Close by, and for the
wheels everywhere, it is the full ground.

Barrack Field and High School Field scenery contains Environment Agency LIDAR data (heights and intensity) © Environment Agency
copyright and/or database right, licensed under the
[Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/),
modified Copernicus Sentinel data 2026, heights from [Terrain
Tiles](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)
and map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL).

### Surveying a field with a phone

`survey.html` (https://jonsole.github.io/rc-flight-sim/survey.html, or `/dev/survey.html`)
is a page for walking a real field with a phone to make its layout more accurate.
Open it in Chrome on the phone and allow location:

- **Record point**: stand on the spot and keep still; it averages GPS for 5–60 s.
- **Photo here**: a quick point at the current position with a photo and compass heading.
- **Walk a line**: adds a point every 3 m as you walk a fence, hedge or mown edge.

The map shows the site's baked ground map, your position and what you have
recorded. Everything is kept on the phone (IndexedDB) until cleared. **Export zip**
shares `survey.json` plus the photos. Each feature keeps its raw GPS values plus its
National Grid position and the site's world position (`local`: x east, z south
of the pilot), ready for `src/sim/location.js`. The conversion is the same
Helmert WGS84 → OSGB36 shift the baker used for OpenStreetMap, good to about 2 m.
Phone GPS adds 2–5 m on top, so averaging and open ground matter.

### Real surfaces

Close up, brick, roof tiles, metal sheets, plaster, boards, tarmac, gravel,
bark, short turf, mountain meadow and stony track are small scans from [Poly Haven](https://polyhaven.com) (CC0), baked by
`python3 tools/bake_scans.py <folder>` into `src/world/scans/` (about 0.8 MB)
and drawn by `src/world/scans.js`. They only vary a surface's own colour, so its
tint still comes from the scenery code, and from far off it looks plain.

Snow lies on roofs as a smooth blanket, rounded over the ridge and edges, with
icicles under some eaves (`src/world/roofSnow.js`).

## Flying with your transmitter

Most transmitters can act as a USB game controller:

- **EdgeTX / OpenTX** (Radiomaster, Jumper, FrSky…): plug in USB and choose
  *USB Joystick (HID)*.
- **Spektrum / others**: use the transmitter's USB sim mode, or a USB sim dongle.

Then press **Esc → Transmitter**, move a stick so the browser sees the device,
and use **Detect** on each channel (move only that stick). Check the direction
bars, tick *Reverse* where needed, and run **Calibrate sticks**. Settings are
saved in the browser.

**Switches & knobs** (same tab): press **Detect** beside a job and flip the
switch. Flaps, smoke, the petrol engine, throttle cut, dual rates and flight assist go where the
switch is (flaps, rates and assist use all three positions of a 3-position
switch), or step on at each press of a push button; a slider or knob can tilt
the FPV camera; and a switch can reset, change camera, watch the AI flyers,
save the start position, pause, mute, and show the HUD, wind arrows or menu.
The radio has to send the switch: in EdgeTX give it a channel under *Mixes*
(channels 5–8 arrive as axes, 9 up as buttons; either works).

Keyboard fallback: arrows = aileron/elevator, A/D = rudder, W/S = throttle,
Hand launch: before throttling up, aileron or rudder turns you round and elevator walks you forward or back, to aim clear of trees.
R = reset, X = save start position, C = camera, G = flight assist, Q = flaps (Super Cub, Ultra Stick), E = start or stop the engine (Ultra Stick), B = smoke, P = pause, H = HUD, M = mute, Esc = menu.
W and S also work with a transmitter plugged in: the keyboard keeps the throttle until you move that stick. On a touch screen the throttle stick moves with them.
P stays paused through opening and closing the menu; press it again to carry on. M is remembered (it's also under Volume in Menu → Flying).

*Start* (Menu → Flying) is *On the runway* (the field's own take-off spot), *In the air* (30 m up) or *Saved position* (greyed out until there is one): press X wherever you are, on the ground and stopped, in the air (height, heading and speed), or with a hand-launch model in your hand after walking and turning, and you start there from then on. One saved position per field, kept in this browser.

## Phones and tablets

On a touch screen the sim shows two on-screen sticks (Mode 2 by default:
throttle and rudder on the left, elevator and ailerons on the right; the
throttle stays where you leave it, the others spring back) and buttons for
camera, reset, flight assist and the menu. Turn the phone sideways. Stick mode
and showing or hiding the sticks are under **Menu → Transmitter**; a connected
transmitter or gamepad still takes priority.

## Challenges

Pick one on the start screen or under *Menu → Challenges* (*Free flying* for
none). Each field has a race of its own, first in the list (below); the rest can
be flown at any field. The course is set out in the most open part of the field, in front of
you, worked out from the trees and buildings there (your scenery edits too).
A box at the top shows the clock and progress, a yellow ring or edge arrow
points to what's next, and **R** starts it again. Your best for each
challenge is kept in this browser, per field and difficulty.

| Field | Its own race (`challenge=run`) |
| --- | --- |
| Ski Resort | **Ski run race**: down a ski run to its turn gate and back up, between the poles. A pole knocked over costs 2 s. Easy 300 m, Normal 640 m, Hard 1.2 km to the middle of the run. |
| Lake Bohinj | **Bridge run**: out over the lake to the old bridge and back, through one of its arches on Normal and Hard. |
| Austrian Valley Flying Club | **River run**: across the valley, along the Drau low over the water, and back. |
| Barrack Field | **Water tower race**: round the old water tower and back. |
| High School Field | **Church race**: over the village, round the church and back. |
| Country Flying Club | **Lake loop**: once round the lake. |

Their gates are set out in `src/game/siteRuns.js` (the course itself is
`src/game/siteRun.js`). AI flyers race too, except under the bridge and down
the ski runs.

**Online scores.** Finished challenges go to a table for each field, challenge
and difficulty, with your name (start screen or *Menu → Challenges*), score and
plane: each player's best counts, the top ten and your own place are shown, and
*Share my scores* turns it off. Scores that can't be sent are kept and sent next
time. The server is the multiplayer one (`server/src/scores.js`); its address is
built into the published game (`SCORE_SERVER` in `src/net/config.js`); a local
copy uses the one set under *Multiplayer → Advanced*. Scores come from the players' own browsers, so it only checks that
they're possible.

Each challenge has three difficulty levels (*Easy*, *Normal*, *Hard*), set
next to the challenge on the start screen or in the Challenges tab:

| Challenge | Easy | Normal | Hard |
| --- | --- | --- | --- |
| Hoops | 7 m hoops, gentle height changes | 5 m | 3.2 m, big climbs and dives |
| Balloon burst | 15 big balloons (1.6 m) up at once, all 8–11 m up | 12, 1 m across, 4–18 m up | 9 small ones (0.6 m), 2–25 m up |
| Limbo | 14 m between the poles | 10 m | 7 m |
| Pylon race | 2 laps | 3 | 5 |
| Streamer cutting | planes at ~7 m/s, 12 m streamers | 8–9 m/s, 8 m | 11–12 m/s, 6 m |
| Spot landing | climb to 10 m, 360° turn at least 10 m wide | 10 m up, 15 m wide | 20 m up, 20 m wide |

| Challenge | What to do |
| --- | --- |
| **Hoops** | Eight floating hoops round a loop at different heights. Fly through them in order, either way through; the next one is lit. The clock runs from the first to the last. |
| **Balloon burst** | Against the clock (2, 5 or 10 minutes; 5 to start with): burst as many helium balloons as you can. They're tied to pegs on strings and dance about in the wind: each has its own gusts and swirls, they sway across the wind, and a gust can push one down so its string goes slack. Your aeroplane leaves turbulence behind it too (air dragged along, downwash, and swirl from the tip vortices and prop, spreading and dying away over a couple of seconds), so a near miss sets a balloon bouncing. and a new one is tied up a couple of seconds after each one goes. Clip a string and the balloon rises away downwind trailing its string: chase it and burst it before it gets out of reach (120 m up or 350 m away). The clock starts when you take off; if you crash, R puts you back in the air and the clock keeps running (*Start again* in the menu starts a new game). |
| **Limbo** | A bar between two poles, starting at 8 m. Fly under it (either way) and it drops, down to 32 cm. Over the top doesn't count; touch it and it falls, ending the run; the poles are solid. Scored by passes. |
| **Pylon race** | Three laps round three inflatable pylons: cross the start line (the white line between two black flags) either way, which sets which way round you race, then round the lit pylon each time, on the outside, on the side its yellow flag sticks out, the way the curved yellow arrow round it points. Later laps must cross the line the same way. Cutting inside one means going back round it, and hitting one is a crash. |
| **Streamer cutting** | Three model aeroplanes fly loops towing a crepe-paper streamer from each wing tip. Cut them with your wings, prop or fuselage, again and again, until only stubs are left; don't hit the aeroplanes. In multiplayer you tow streamers too, and everyone can cut everyone's (the streamer aeroplanes are your own, not shared). |
| **Spot landing** | Take off and climb to 10 m, fly a nice gentle 360° turn anywhere (it only counts while the turn is wide enough: a quick spin round doesn't), then cut the throttle right back and glide in to the spot (a red bullseye with white rings at 2, 5 and 10 m and orange cones, painted on the runway). A checklist on the left of the screen ticks off each step and shows the one to do now (with the throttle setting, and why the turn isn't counting when it isn't: too low, too tight), while the box at the top shows the height, degrees flown (of 360°) or distance to go; phones and small windows show just the current step. Scored by how far from the middle you first touch down (a blue flag marks it): within 1 m is a bullseye. Opening the throttle again after cutting it, or crashing on landing, means no score. |

Everything in a course casts a shadow: what stays put (pylons, hoops, poles, cones, flags) through one sharp shadow for the course, laid over the ground and redrawn only when something in it moves or the sun does; the streamer planes like your own aeroplane; and each balloon a soft round shadow, fainter the higher it is.

The code is in `src/game/`: `courses.js` (the courses), `challenges.js`
(clock, scores, HUD, sounds, multiplayer streamers), `ribbon.js` (the
streamers: light paper that drifts with the air, flutters and is towed),
`arena.js` (finding open sky), `shadow.js` (the courses' shadows) and `geom.js` (through a hoop, touching a
streamer or a ball).

## Views

| View | What it is |
| --- | --- |
| Line of sight | You stand at the flight line, 1.7 m eye height, and track the model. Optional auto-zoom keeps it visible at range. Pilot position is adjustable. |
| FPV | From the pilot's seat (looking past the Vickers gun, cabane struts and radiator) or a top-wing camera pod. Adjustable uptilt and FOV, an INAV-style OSD (battery, mAh, speed, altitude, home arrow, timer), motor vibration, and the video link: analog static, DJI digital that goes blocky and freezes, Walksnail that smears and sticks before it does, HDZero that breaks up into pixels, or a perfect picture. It weakens with distance, behind trees, buildings and hills, and with the angle of the antenna (`src/sim/videoLink.js`, `src/view/fpvVideo.js`). |
| Chase | A follow camera, handy while learning. |

## Flight model

The motor model in `src/sim/drive.js` preserves static calibration. As axial
airspeed rises the estimated shaft load falls, RPM rises and current draw
drops. EDFs have a separate inlet loss for off-axis flow, coast time and
windmilling drag. Wing profile drag rises at high lift, alongside existing
induced drag. Form drag increases at high dynamic pressure. These are
bounded approximations without measured motor, fan or airframe curves.

[Flight test comparison](https://jonsole.github.io/rc-flight-sim/dev/flight-tests.html)
includes the Arrows wing revision against 7e6612d and the earlier airframe
update against ffcbf00. Run `node tools/arrows-slow.js` to repeat the
Arrows 3S and 4S tests. It sweeps 6–21° incidence in 0.125° steps and
balances pitch, thrust and vertical force. The lowest accepted speed must
hold altitude within 0.1 m for three seconds in free flight and finish
within 0.25 m/s of the initial airspeed. The separate wing-only test
sums panel lift at 10 m/s and 12° angle of attack with the fan off.
Lift limits are simulator estimates informed by pilot feedback.

For the earlier airframe tests, run
`node tools/envelope.js` with the same script on each revision to reproduce
the manoeuvres. It uses manual controls in still air, with failure disabled
to isolate handling. A rotating stall requires simultaneous descent,
rotation and wing separation. Recovery means attached flow and low angular
rates for 0.2 seconds above the reference speed. It can end in a dive.

`src/sim/airframe.js` projects separated wing strips onto tail surfaces
with a delay for wake development and clearance. The F-22 retains its
existing close-coupled elevon model. Signed root moments drive independent
wing bending and twist, with less correction near cruise. Transverse drag
acts fore and aft to capture rotational damping. EDFs also get an estimated
forebody normal force. Wake widths, stiffness and body coefficients are
estimates. The held tests allow time for these effects to settle, while
the short static trim samples below mostly measure the undeformed airframe.

Run `npm run --silent bench:flight` to generate JSON for every stock
aircraft and the 4S 1400 mAh L-39. Compare identical versions of the script
in still air. All speeds are in m/s.

- The longitudinal solver balances pitch and lift for full-power level
  speed and excess acceleration at 1.5 times the estimated stall speed.
  The power-off polar samples every 0.5° for minimum trimmed 1 g speed,
  best glide ratio and approximate sink speed there.
- The vertical climb records metres gained in one second at full power
  from a vertical entry at 1.5 times stall speed. Dive loss is metres to
  arrest descent with 45% up stick from a 35° power-off dive at twice stall
  speed. Both use free flight with assists off. A missing result is null.
- Terminal speed balances drag against weight in a constrained axial
  power-off dive. RPM and amps use a fresh pack at full throttle with
  20 m/s axial flow. These checks are for comparing simulator changes.

`src/sim/` is a rigid-body model built from individual lifting surfaces: each
wing is split into spanwise panels, plus tailplane, fin and fuselage. Every
panel sees its own local airflow (body rotation, prop wash and wing downwash),
with lift and drag curves that stall and become flat-plate past the stall
(optionally with hysteresis: a stalled wing stays stalled until the nose has
dropped a few degrees below the stall angle, as on the AeroScout).
Each wing panel uses its own Reynolds number (local airspeed times chord
divided by air viscosity) to adjust stall onset and maximum lift. The EDFs
have separate estimates of washout, root and tip stall angles, transition
width, lift loss and recovery in `src/aircraft/edf.js`. These are simulation
estimates, without measured airfoil polars. Propeller models use a smaller low-Reynolds correction. Their individual
stall characteristics are also estimates.

- The S.E.5a has staggered stall onset. Separation on one wing reduces
  dynamic pressure on the corresponding panel of the other wing.
- EasyStar washout and the AeroScout’s outboard stall margin favour
  root-first separation. Their existing recovery thresholds still apply.
- The three Buschtrottels use the fraction of each panel covered by a
  leading-edge slat, with a small estimated benefit from ShockCub tip plates.
- The Mini F-22 adds vortex lift and drag that fade with local separation.
- The Kestrel includes a slow alternating lift fluctuation at high angles
  of attack to approximate wing rock, plus revised fuselage side force.
  It and the S.E.5a estimate wing slipstream coverage from propeller size
  and location.

Separation builds and clears over distance travelled in chord lengths.
On the jets a separated panel needs a lower angle to reattach. Partial
separation adds small, repeatable lift fluctuations and reduces aileron
effectiveness as separation grows. **View → Screen → Show stall on wings**
colours each section by separation. The HUD gives the highest percentage
on each side. This percentage measures the model's blend between attached
and separated flow, not the fraction of wing area stalled.

Stability, damping, adverse yaw, dihedral effect, wing drop at the stall and
the tail-dragger ground handling come out of that rather than being scripted.
Also modelled: ground surfaces (mown runway, field grass, rough ground and the
gravel pad, each with its own rolling resistance, stiction and bumps),
collisions with trees, the club hut, the windsock pole, the
fence and the table (solid objects push back and crash the model on a hard
hit; foliage is soft and catches a slow model in the branches),
ground effect (within about a wingspan of the ground: less
induced drag, more lift, less downwash at the tail), electric motor thrust
fall-off with airspeed, torque reaction,
a LiPo battery with voltage sag, wind with a boundary-layer gradient and gusts,
spring/damper landing gear with wheel and skid friction, and crash detection.
A crash doesn't cut the power: the motor, controls and assist keep working
until the prop breaks or the battery is flat. The prop breaks if any part of
its disc hits something while it's turning: ground, wall, trunk or just leaves.
Trees have branches scattered through them that dent or break what meets them,
depending on the speed; the leaves and twigs between only slow the model down.

A hard touchdown or a glancing blow against a solid obstacle can leave
the aircraft flyable with damage. Each damaged part is named on screen for
a few seconds. If the plane clips something and flies on, it no longer
counts as crashed (except in a challenge).
A bent main wheel toes in and adds drag during rollout. A damaged wing
loses lift, gains drag and has less aileron or elevon travel. The model
uses the worst impact on each part, starting at 65% of its breakage
speed measured perpendicular to the surface. This threshold and the
handling changes are estimates. Tuning keeps the damage. Reset (R)
repairs the aircraft.

At touchdown each wheel spins up under load. A drifting wheel shares
grip between spinning up and resisting sideways motion. Wheels keep
spinning through a bounce and slow down in the air. The gear absorbs
more energy on fast compression. Wheel inertia, bearing drag and tyre
damping are estimates. A fast touchdown can still pitch a taildragger
up and lift it back into the air.

The ground effect calculation accounts for wing bank and the area of each
attached panel. Wing airflow takes time to separate and reattach during
quick pitch changes. The player model also shows each wing bending with
its load. Partial wing damage leaves a lasting bend in the outer wing, most
visible in chase view. Negative overload bends the tip downwards. The control surface and wingtip lights
follow the bend. Reset straightens the wing again. This is a visual
approximation. Collision geometry stays rigid.

The E-flite numbers (`src/aircraft/se5a.js`) follow E-flite's published specs:
899 mm span, 716 mm length, 1303 g with a 4S 2200 mAh pack, 3513-1100Kv motor
with a 10x5 prop, and the CG at 72 mm behind the top-wing leading edge. Wing
area (~0.28 m²), inertia, drag and the thrust curve are not published and are
estimated (about 1.25:1 static thrust to weight on 4S).

Flight assist mimics the BNF receiver: **AS3X** (rate-gyro damping, gains
scaled with airspeed) and **SAFE** (self-levelling with bank and pitch
limits). Switch with G or an assigned transmitter switch.

```bash
npm test           # flight-model checks: stability, trim, stall, controls, takeoff, crash
```

## Neural-network pilots

`ml/` trains small neural networks to fly the models, on the same flight
model the game runs (under Node, no browser): hold a heading, height and
speed, fly through waypoints, or recover from an upset. Training uses
Evolution Strategies across every CPU core.

```bash
npm run train -- --aircraft hobbyzone-aeroscout --task hold --gens 150
npm run train:eval -- --policy ml/runs/hold-hobbyzone-aeroscout/best.json
```

See [ml/README.md](ml/README.md) for the tasks, rewards, observations and options.

**AI flyers.** (*Show their labels* there turns off the names over them.)
*Menu → Flying → AI flyers* puts up to six aeroplanes in the
sky with you, each flown by small trained networks (`src/ml/aiFlyers.js`,
`src/ml/aiPilot.js`). A model with its take-off and landing skills flies a
club day: taxi out (or carried out), take off into wind, circuits on the far
side of the strip from the pilots with the odd aerobatic manoeuvre, land,
back to the pits, and again; one on the runway at a time, and they hold or
go around if you're on it. In more than a light wind they take off and land
straight into it, across the field if need be, on a strip checked clear of
trees and fences. Others wander over the field at 40–70 m. They are drawn
like other players (label, off-screen marker, shadow) and you can collide
with them; after a crash one is back a few seconds later. Only you see
them. Pick *A mix*, *Same as mine* or one model; only models with a policy
in `src/ml/policies/` are offered. To add or update a skill, train it and
copy it into the game:

```bash
npm run train -- --aircraft buschtrottel-shockcub --task hold --gens 100
node ml/export-policy.js ml/runs/hold-buschtrottel-shockcub/best.json
npm run train -- --aircraft buschtrottel-shockcub --task land --gens 200 --init src/ml/policies/buschtrottel-shockcub.json
node ml/export-policy.js ml/runs/land-buschtrottel-shockcub/best.json
```

## Project layout

```
src/sim/       physics (no rendering): aero.js, aircraft.js, obstacles.js, terrain.js, wind.js
src/aircraft/  aircraft registry (index.js, defs.js), settings and 3D model files (models/), flight-model builders, the propeller
src/ml/        neural-network pilot: the network and what it sees (shared with the trainer)
ml/            training harness for neural-network pilots (Node only, see ml/README.md)
src/world/     sky, terrain, runway, trees, windsock
src/view/      camera rig (LOS / FPV / chase)
src/input/     transmitter (Gamepad API) + keyboard, expo & rates, switches
src/ui/        OSD/HUD, settings panel
src/game/      challenges: hoops, balloons, limbo, pylon race, streamer cutting, spot landing
src/audio/     synthesised motor, prop, servo, wheel and airflow sounds
tests/         vitest flight-model tests
```

## Aircraft files

Each aircraft's settings are a JSON file in `src/aircraft/models/`, so they
can be read and edited on GitHub:

| File | Aircraft |
| --- | --- |
| `eflite-se5a-900.json` | E-flite S.E.5a 900mm |
| `buschtrottel-shockcub.json` | Buschtrottel ShockCub |
| `buschtrottel-highlander.json` | Buschtrottel Highlander |
| `buschtrottel-agro.json` | Buschtrottel Agro |
| `fms-super-cub-1300.json` | FMS Super Cub 1300mm |
| `fms-super-cub-1300-floats.json` | FMS Super Cub on floats |
| `ft-mini-f22.json` | Flite Test Mighty Mini F-22 |
| `hobbyzone-aeroscout.json` | HobbyZone AeroScout S 2 1.1m |
| `multiplex-easystar.json` | Multiplex EasyStar |
| `arrows-viper-50.json` | Arrows Viper 50mm EDF |
| `arrows-hawk-50.json` | Arrows BAE Hawk 50mm EDF |
| `arrows-t33-50.json` | Arrows T-33 50mm EDF |
| `arrows-avanti-50.json` | Arrows Avanti 50mm EDF |
| `arrows-l39-50.json` | Arrows L-39 Albatros 50mm EDF |
| `eflite-habu-ss-50.json` | E-flite Habu SS 50mm EDF |
| `fms-futura-64.json` | FMS Futura 64mm EDF |
| `eflite-extra-300-1300.json` | E-flite Extra 300 3D 1.3m |
| `hangar9-ultra-stick-30cc.json` | Ultra Stick 30cc petrol 2.05m |
| `kestrel-3d.json` | Kestrel 3D 900 |

Each has `builder` (the code that turns the settings into a flight model and
3D model: `se5a`, `buschtrottel`, `f22`, `aeroscout`, `easystar`, `edf`, `kestrel`, `extra`, `stick` or `supercub`), `id`, `name`, `summary`, `notes`
(explanations, ignored by the code), the builder's settings, `model` (its 3D
model file, below) and `tuning`.
Units are metres, kilograms, newtons and seconds; angles are in degrees
where the name ends in `Deg` (`"elevatorThrowDeg": 12`). `tuning` holds
built-in changes in the Tuning tab's terms (`"elevator": 10`, `"cells": 4`,
`"cgFromLE": 78` ...): paste the `"tuning"` from a Tuning-tab Export there to
make it the model's default for everyone. `src/aircraft/index.js` reads every
file in the folder: a new file (say a copy of the ShockCub with other
colours, prop or mass) is a new aircraft in the list.

## 3D models (Blender)

The Kestrel, the Extra 300, the Ultra Stick and the Super Cub are generated by `src/aircraft/kestrelModel.js`, `src/aircraft/extraModel.js`, `src/aircraft/stickModel.js` and `src/aircraft/supercubModel.js` using the same named hinges and part groups. For the other aircraft the 3D model is a glTF file, `src/aircraft/models/<id>.glb`,
named by `"model"` in its JSON file. It is only the look: how it flies comes
from the JSON settings. The files load with the flying field at start-up,
before *Fly* can be pressed. The propeller is the one thing drawn in code
(`src/aircraft/prop.js`), at the file's `prop` marker, so the prop set in the
Tuning tab (size, blades, tips) is the one you see.

**Editing in Blender:** File → Import → glTF 2.0, open the `.glb`. The nose
points along +X, the right wing along −Y, Z is up; units are metres. Edit
away, then File → Export → glTF 2.0 with Format *glTF Binary (.glb)* and
save over the same file. On GitHub, upload it into `src/aircraft/models/`
(Add file → Upload files) to replace the old one. Tick *Data → Mesh → Loose
Edges* when exporting to keep thin lines such as the S.E.5a's rigging wires.

The game finds the parts that move by their object names (Blender's `.001`
endings are fine; children of a named object go with it):

| Name | What it does |
| --- | --- |
| `aileron_R`, `aileron_L` | Ailerons |
| `flap_R`, `flap_L` | Flaps |
| `elevator`, `rudder` | Elevator and rudder |
| `elevon_R`, `elevon_L` | Elevons (the F-22) |
| `wheel_R`, `wheel_L` | Roll along the ground and ride up on the tyre |
| `tailwheel` | Steers with the rudder (a nose wheel too: the AeroScout's is named this) |
| `prop` | An empty on the prop shaft, its X axis along it: the prop set in the Tuning tab is drawn and spun there (don't model the prop) |
| `pilot` | Hidden in the FPV (cockpit) view |
| `wing_R`, `wing_L`, `tail`, `gear_R`, `gear_L`, `canopy` | Groups that break off in a crash |

A control surface (and a wheel or tail wheel) turns about its object's
**origin**, along the object's **local X axis** (the red arrow; show it with
Object properties → Viewport Display → Axes). Put the origin on the hinge
line and the X axis along the hinge, either way round: the game works out
which way is trailing edge down. To move or turn just the origin, tick
Options → Transform → Affect Only *Origins* in the 3D view. Everything else
can be named and arranged however you like. A material whose name starts
with `decal` (roundels, lettering) is drawn over the surface it sits on
without flickering. The flat-shaded foam pieces come in as loose triangles:
Mesh → Clean Up → Merge by Distance joins them, then Shade Flat keeps the
faceted look.

## Adding an aircraft

Each aircraft is a registry entry in `src/aircraft/index.js`, built from its
JSON file:

```js
{ id, name, summary, defaultAssist, def, geometry, views, modelFile, createModel }
```

- `def`: the flight model (mass, inertia, lifting surfaces, contact points,
  motor, battery, trim, assist gains), as consumed by `src/sim/aircraft.js`.
- `views`: camera mounts in body axes (`cockpit`, `pod`), `span` for LOS
  auto-zoom, and `chase` distances.
- `createModel({ prop })`: returns `{ root, parts, update(aircraft, dt), setPilotVisible(bool) }`
  from the model file (`"model"` in the JSON file, loaded by `loadModelFiles()`),
  with the propeller drawn in code; `prop` is the prop as tuned.
- `def.handLaunch` (optional): `{ height, speed, pitch, throttle }` for a model
  with no wheels. It starts in the pilot's hand and is thrown along its nose
  once the throttle reaches `throttle`. The wheel tests are skipped for it.
- `def.cruiseThrottle` (optional, default 0.5): the throttle the trim test
  flies at, for an overpowered model that climbs at half throttle.

Another size of S.E.5a, or another Buschtrottel, is just another JSON file.
A different type needs its own builder (its flight model) and a model file
made in Blender. The flight
tests run automatically for every registered aircraft.

## Multiplayer

Players who join the same room code see each other's aeroplanes (menu → Multiplayer, or share an invite link `…/?room=CODE`). Each browser flies its own aeroplane and sends its state about 15 times a second through a small relay, `server/`: a Cloudflare Worker with one Durable Object per room (`server/relay.js` is the same relay as a plain Node server). Everything goes over secure WebSocket on port 443, so it works behind NAT and firewalls; no peer-to-peer connections are made.

- Hosting: Cloudflare Workers Builds deploys the relay from this repository on every push to main, using `wrangler.toml` at the repo root (no build command; deploy command `npx wrangler deploy`).
- Local relay: `cd server && npm install && npm start` (or `npx wrangler dev`), then set Server to `ws://127.0.0.1:8787` in the Multiplayer menu.
- No server is built into the game: enter the relay's address under *Menu → Multiplayer → Advanced → Server* (e.g. your Worker's `wss://….workers.dev` address). Invite links carry it (`&server=`), so the people you invite don't have to.
