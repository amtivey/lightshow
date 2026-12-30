#pragma once
#include "audio.h"
#include <algorithm>
#include <array>
#include <bit>
#include <cmath>
#include <numbers>
#include <random>
#include <span>
#include <string>
#include <string_view>
#include <vector>

namespace luma {
struct Color { float r, g, b, a = 1; };
struct Palette {
    const wchar_t* name;
    Color stops[5];
};

inline constexpr Palette palettes[]{
    {L"Prism", {{.001f,.98f,1}, {.035f,.19f,1}, {.51f,.05f,1}, {1,.018f,.23f}, {1,.48f,.021f}}},
    {L"Tidal", {{.004f,.06f,.13f}, {.008f,.24f,.31f}, {.015f,.57f,.54f}, {.18f,.86f,.68f}, {.72f,1,.87f}}},
    {L"Ember", {{.22f,.002f,.012f}, {.65f,.009f,.006f}, {1,.062f,.005f}, {1,.32f,.02f}, {1,.78f,.29f}}},
    {L"Orchid", {{.045f,.009f,.15f}, {.19f,.035f,.42f}, {.49f,.09f,.52f}, {.86f,.24f,.55f}, {1,.65f,.71f}}},
    {L"Glacier", {{.01f,.07f,.26f}, {.025f,.26f,.68f}, {.12f,.59f,.94f}, {.46f,.86f,1}, {.9f,.98f,1}}},
    {L"Midnight", {{.009f,.012f,.075f}, {.026f,.04f,.18f}, {.072f,.12f,.37f}, {.16f,.28f,.53f}, {.4f,.57f,.81f}}},
    {L"Honey", {{.15f,.034f,.009f}, {.41f,.12f,.028f}, {.74f,.32f,.069f}, {.97f,.62f,.24f}, {1,.89f,.59f}}},
};
inline constexpr const wchar_t* scenes[]{L"Silk", L"Halo", L"Rush", L"Terrain",
    L"Julia", L"Plasma", L"Galaxy", L"Crystal", L"Aurora", L"Orbit", L"Hive", L"Ripple", L"Nebula", L"Laser", L"Coral", L"Torus"};
inline constexpr int sceneCount = int(std::size(scenes)), paletteCount = int(std::size(palettes));
// Flowing sheets, radial grids, tunnels, fractals, and star fields.
inline constexpr int family[]{0,1,2,0,3,2,4,3,0,1,1,0,4,2,3,1};
static_assert(std::size(family)==sceneCount);

struct SectionDetector {
    std::array<float,6> baseline{};
    std::array<float,7> rhythm{};
    int samples = 0;
    float age = 0, silence = 0, evidence = 0, gap = 2, cooldown = 0;

    bool advance(const Signal& signal, bool beat, float dt) {
        cooldown = std::max(0.f,cooldown-dt);
        gap += dt;
        float level = 0, reference = 0;
        for (size_t i=0;i<6;i++) {
            level += signal.levels[i];
            reference += baseline[i];
        }
        if (level < .0004f) {
            silence += dt;
            evidence = 0;
            return false;
        }
        bool resumed = silence >= .9f && age > 1.4f;
        silence = 0;
        bool tempo = false;
        if (beat) {
            if (gap>=.2f && gap<=1.2f) {
                std::rotate(rhythm.begin(),rhythm.begin()+1,rhythm.end());
                rhythm.back() = gap;
                if (++samples >= 7) {
                    auto history = rhythm;
                    std::sort(history.begin(),history.begin()+4);
                    std::sort(history.begin()+4,history.end());
                    float ratio = history[5]/history[2];
                    tempo = history[3]<1.18f*history[0] && history[6]<1.18f*history[4]
                         && (ratio<.74f || ratio>1.35f);
                }
            } else samples = 0;
            gap = 0;
        }
        // Compare the distribution of energy independently of overall gain.
        float distance = 0;
        for (size_t i=0;i<6;i++)
            distance += .5f*std::abs(signal.levels[i]/level-baseline[i]/std::max(.0001f,reference));
        float ratio = level/std::max(.0001f,reference);
        bool changed = ratio>3.4f || ratio<.23f || distance>.57f ||
                       (distance>.34f && (ratio>1.95f || ratio<.48f));
        evidence = std::max(0.f,evidence+(changed ? dt : -dt*2));
        bool jump = cooldown<=0 && (resumed || tempo || (age>1.4f && evidence>=.28f));
        if (jump || resumed) {
            *this = {};
            cooldown = 2.5f;
        }
        float alpha = dt/(std::min(age,2.5f)+dt+.000001f);
        for (size_t i=0;i<6;i++) baseline[i] += alpha*(signal.levels[i]-baseline[i]);
        age += dt;
        return jump;
    }
};

inline constexpr const wchar_t* mirrors[]{
    L"Auto", L"Left / right", L"Four-way", L"Triad", L"Lotus",
    L"Sixfold", L"Octagon", L"Tiles", L"Off"
};
inline constexpr int mirrorCount = int(std::size(mirrors));
// Keep shader IDs stable even when the menu changes.
inline constexpr int mirrorIds[]{0,1,3,4,5,6,7,8,9};
static_assert(std::size(mirrorIds)==mirrorCount);

inline constexpr const wchar_t* danceNames[]{L"Off",L"Solo",L"Mirrors",L"Pop",L"Trio",L"Haze",L"Auto"};
inline constexpr int danceCount = int(std::size(danceNames))-2; // Without Off and Auto.

// What shuffle and Auto may pick, with one bit per name. See docs/shuffle-picks.md.
// The names are also the saved IDs. If a label changes, keep its old name as the ID.
enum PickGroupId { scenePicks, dancePicks, mirrorPicks };
struct PickGroup {
    const wchar_t* title;
    std::span<const wchar_t* const> names;
};
inline constexpr PickGroup pickGroups[]{
    {L"Scenes",scenes}, {L"Dance",{danceNames+1,danceCount}}, {L"Mirrors",{mirrors+1,mirrorCount-2}}
};
static_assert(sceneCount<32);
constexpr unsigned everyPick(int group) { return (1u<<pickGroups[group].names.size())-1; }

// The names that are off, each ending in a null, as REG_MULTI_SZ wants them.
inline std::wstring namesOff(int group, unsigned on) {
    std::wstring list;
    for (size_t i=0;i<pickGroups[group].names.size();++i)
        if (!(on>>i&1)) list.append(pickGroups[group].names[i]).push_back(0);
    return list;
}
// Reads that list, up to an empty name. Unknown names are ignored.
inline unsigned picksWithout(int group, const wchar_t* list) {
    unsigned on=everyPick(group);
    for (std::wstring_view name=list; !name.empty(); name=name.data()+name.size()+1)
        for (size_t i=0;i<pickGroups[group].names.size();++i)
            if (name==pickGroups[group].names[i]) on&=~(1u<<i);
    return on;
}

struct Mirrors {
    int mode = 0, from = 6, current = 6;
    int remaining = 4;
    float blend = 1, elapsed = 0;
    std::minstd_rand random{std::random_device{}()};

    unsigned currentPick() const {
        return 1u << (std::find(std::begin(mirrorIds),std::end(mirrorIds),current)-std::begin(mirrorIds)) >> 1;
    }
    // Pick another mirror that is on, a preferred one if possible. With none on, show no mirror.
    int pick(unsigned on, unsigned preferred) {
        unsigned others = on & ~currentPick();
        if (others & preferred) others &= preferred;
        if (!others) return on ? current : mirrorIds[mirrorCount-1];
        for (int skip = random() % std::popcount(others); skip; --skip) others &= others-1;
        return mirrorIds[1+std::countr_zero(others)];
    }
    void select(int choice, bool instant = false, unsigned on = everyPick(mirrorPicks), unsigned preferred = 0) {
        mode = (choice + mirrorCount) % mirrorCount;
        int next = mode ? mirrorIds[mode] : pick(on,preferred);
        // Staying on the same mirror lets a running fade finish.
        if (instant || next != current) {
            from = current;
            current = next;
            blend = instant ? 1.f : 0.f;
        }
        elapsed = 0;
        remaining = random() % 2 ? 4 : 8;
    }
    void advance(float dt, bool beat, bool hold = false, unsigned on = everyPick(mirrorPicks)) {
        blend = std::min(1.f, blend + dt / .62f);
        if (mode) return;
        // Follow musical phrases. Keep moving if the source is quiet or beatless.
        elapsed += dt;
        if (beat) --remaining;
        if (!hold && ((beat && remaining <= 0) || elapsed >= 9.f)) select(0,false,on);
    }
};

// Draw without replacement. At a reshuffle boundary, keep the last item
// eligible for this round but never pick it twice in a row.
struct Shuffle {
    std::vector<int> bag;
    bool first = true;
    // At least one item other than the current one must be on.
    int pick(int current, int size, std::minstd_rand& rng, const int* groups = nullptr, unsigned on = ~0u) {
        if (groups && std::none_of(bag.begin(),bag.end(),[&](int i){return groups[i]!=groups[current];}))
            bag.clear();
        if (bag.empty()) {
            for (int i = 0; i < size; ++i)
                if ((on>>i&1) && (!first || i != current)) bag.push_back(i);
            first = false;
            std::shuffle(bag.begin(), bag.end(), rng);
            if (bag.back() == current) std::swap(bag.front(),bag.back());
        }
        if (groups) {
            auto candidate = std::find_if(bag.rbegin(),bag.rend(),[&](int i){return groups[i]!=groups[current];});
            if (candidate != bag.rend()) std::iter_swap(candidate,bag.rbegin());
        }
        int result = bag.back();
        bag.pop_back();
        return result;
    }
};

struct BeatClock {
    std::array<float,5> intervals{};
    int samples = 0, count = 0, interval = 8;
    float age = 2, period = .5f;
    bool anchored = false;
    void restart() {
        count = samples = 0;
        anchored = false;
        age = 2;
    }
    bool advance(float dt, bool beat, bool enabled) {
        age += dt;
        if (!beat) return false;
        if (age > 1.5f) restart();
        if (age >= .20f && age <= 1.20f) {
            intervals[samples++ % 5] = age;
            auto sorted = intervals;
            int n = std::min(samples,5);
            std::sort(sorted.begin(),sorted.begin()+n);
            period = sorted[n/2];
        }
        age = 0;
        if (!enabled) return false;
        if (!anchored) { anchored = true; return false; }
        if (++count < interval) return false;
        count = 0;
        return true;
    }
};

// Use the pre-gain spectrum. A slowly falling reference preserves the contrast
// between a breakdown and a chorus, even as the spectrum display adapts.
struct Dynamics {
    float intensity=.55f, reference=.15f, bassPeak=0, elapsed=0, dropAge=10;
    float burst=0;
    void advance(const Signal& s, float dt) {
        float power=0;
        for (float level:s.levels) power+=level*level;
        float rms=std::sqrt(power);
        if (elapsed==0 && rms<.0004f) return;
        elapsed+=dt;
        reference=std::max({.085f,rms,reference*std::exp(-dt/22)});
        float target=std::pow(std::min(1.f,1.55f*rms/reference),.75f);
        intensity+=(target-intensity)*(1-std::exp(-dt/(target>intensity ? .055f : .36f)));

        // A returning sub-bass line must beat the recent bass peaks, not just
        // the trough between two ordinary kicks.
        float low=std::hypot(s.levels[0],.55f*s.levels[1]);
        dropAge+=dt;
        if (elapsed>1.1f && dropAge>1.8f && low>.31f*reference &&
            low>.53f*rms && low>2.15f*bassPeak)
            dropAge=0;
        bassPeak=std::max(low,bassPeak*std::exp(-dt/1.45f));
        burst=(1-std::exp(-dropAge/.026f))*std::exp(-dropAge/.62f);
    }
    float drive() const { return .08f+1.13f*intensity+.33f*burst; }
};

enum PaletteId { prism, tidal, ember, orchid, glacier, midnight, honey };
enum ColorChoice { followMusic = -2, shuffleColors = -1 };

struct Mood {
    float bass=0, brightness=0, energy=0, pace=0, held=0, cooldown=0;
    int candidate=-1;

    int advance(const Signal& s, const Dynamics& dynamics, bool beat, float dt) {
        const auto& [sub,low,body,mid,high,air]=s.levels;
        float total=sub+low+body+mid+high+air;
        float a=1-std::exp(-dt/.85f);
        bool audible=total>.0004f;
        bass+=a*((audible ? (sub+.65f*low)/total : 0)-bass);
        brightness+=a*((audible ? (high+air+.28f*mid)/total : 0)-brightness);
        energy+=a*((audible ? dynamics.intensity : 0)-energy);
        pace=pace*std::exp(-dt/1.5f)+(beat ? 1/1.5f : 0);
        cooldown=std::max(0.f,cooldown-dt);
        bool drop=dynamics.burst>.6f;
        int next=drop ? ember
            : energy<.24f ? midnight
            : brightness>.35f ? glacier
            : bass>.42f && energy>.67f ? ember
            : bass>.34f ? orchid
            : pace>1.8f && energy>.52f ? honey
            : brightness>.16f || energy<.43f ? tidal : honey;
        if (next!=candidate) { candidate=next; held=0; }
        held+=dt;
        if (drop || (!cooldown && held>.85f && (beat || next==midnight || held>1.45f))) return next;
        return -1;
    }
};

// Keep these limits in step with DANCE in web/sequence.js.
namespace dance {
constexpr float LOUD_ENTER=.08f, LOUD_EXIT=.055f, RELATIVE_ENTER=.25f, RELATIVE_EXIT=.17f;
constexpr double QUIET_HOLD=.8, KICK_PEAK=.09;
constexpr double TEMPO_MIN=1.4, TEMPO_MAX=2.65, TEMPO_SLACK=.05, TEMPO_STEP=1.015, TEMPO_KEEP=1.25;
constexpr int HITS_MIN=8, HITS_KEPT=13;
constexpr double GRID_ENTER=.80, GRID_EXIT=.55, COVER_ENTER=.64, COVER_EXIT=.56, COVER_WINDOW=.17;
constexpr double LOST_BEATS=2.5;
constexpr float FADE_OUT=.6f;
}

struct DanceRhythm {
    double clock=0, quiet=10, pending=0, onset=0, tempo=2;
    std::array<double,dance::HITS_KEPT> hits{};
    int count=0;
    bool active=false;

    float period() const { return float(1/tempo); }
    void close() { active=false; count=0; }

    // Fit an eighth-note grid only on hits. Aligned phases give a grid score near 1.
    double measure() const {
        using namespace dance;
        if (count<HITS_MIN) return 0;
        auto times=std::span(hits).first(count);
        double slack=active ? TEMPO_SLACK : 0;
        double needGrid=active ? GRID_EXIT : GRID_ENTER, needCover=active ? COVER_EXIT : COVER_ENTER;
        double best=1, result=0;
        bool kept=false;
        for (double f=TEMPO_MIN*(1-slack);f<=TEMPO_MAX*(1+slack);f*=TEMPO_STEP) {
            double x=0, y=0;
            for (double t:times) {
                double p=4*std::numbers::pi*f*(t-times.front());
                x+=std::cos(p);
                y+=std::sin(p);
            }
            double grid=std::hypot(x,y)/count;
            if (grid<needGrid) continue;
            // Either half can be the beat. Count distinct beats so slow pulses can't double up.
            double phase=std::atan2(y,x)/(4*std::numbers::pi);
            int covered=0;
            for (double side:{0.,.5}) {
                int n=0;
                double last=-1;
                for (double t:times) {
                    double beat=(t-times.front())*f-phase+side, k=std::round(beat);
                    if (std::abs(beat-k)<COVER_WINDOW && k!=last) { ++n; last=k; }
                }
                covered=std::max(covered,n);
            }
            double cover=covered/((times.back()-times.front())*f+1);
            double score=std::min(grid/needGrid,cover/needCover);
            // The hold range can fit a beat and its half. Prefer the current tempo.
            bool closeTempo=active && std::max(f/tempo,tempo/f)<TEMPO_KEEP;
            if (score<1 || (kept && !closeTempo)) continue;
            if (score>=best || (closeTempo && !kept)) { best=score; result=f; kept=closeTempo; }
        }
        return result;
    }

    void advance(double dt,bool beat,float rms,float reference) {
        using namespace dance;
        clock+=dt;
        bool loud=rms>=std::max(active ? LOUD_EXIT : LOUD_ENTER,reference*(active ? RELATIVE_EXIT : RELATIVE_ENTER));
        quiet=loud ? 0 : quiet+dt;
        // Allow a kick to peak after detection, but time it from the onset.
        if (beat) { pending=KICK_PEAK; onset=clock; }
        if (pending>0 && loud) {
            pending=0;
            if (count==HITS_KEPT) std::shift_left(hits.begin(),hits.end(),1);
            else ++count;
            hits[count-1]=onset;
            if (double measured=measure()) { tempo=measured; active=true; }
            else if (active) close();
        }
        pending=std::max(0.,pending-dt);
        double lost=LOST_BEATS/(active ? tempo : TEMPO_MIN);
        if (quiet>=QUIET_HOLD || (count && clock-hits[count-1]>=lost)) close();
    }
};

struct DanceDirector {
    int mode=0, groove=0, peak=0, last=0;
    float phase=0, opacity=0, pendingDrop=0;
    bool leaving=false; // No mode was on at the last pick.

    // Return the next mode that is on, or 0 if none are.
    int pick(bool drop, float intensity, unsigned on) {
        static constexpr int drops[]{4,3,4,2}, calm[]{5,1}, lively[]{2,3,5,2,1,5};
        std::span<const int> modes=lively;
        if (drop) modes=drops;
        else if (intensity<.48f) modes=calm;
        // Skip the last pick so that no mode comes up twice in a row.
        auto fits=[&](int id) { return id!=last && (on>>(id-1)&1); };
        if (std::any_of(modes.begin(),modes.end(),fits)) {
            int& next=drop ? peak : groove;
            while (!fits(modes[next%modes.size()])) ++next;
            return modes[next++%modes.size()];
        }
        // Otherwise take the next one in panel order, which can be the last pick again.
        for (int i=0;i<danceCount;++i) {
            int id=(last+i)%danceCount+1;
            if (on>>(id-1)&1) return id;
        }
        return 0;
    }

    bool advance(float dt, float period, const Dynamics& d, bool active, float dancerShare=.5f, int selection=6,
                 unsigned on=everyPick(dancePicks)) {
        float beats=dt/period;
        pendingDrop=d.elapsed>0 && d.dropAge==0 ? 1.5f : std::max(0.f,pendingDrop-dt);
        bool drop=active && pendingDrop>0;
        if (drop) pendingDrop=0;
        if (!active || !selection || dancerShare<=0) {
            phase=0;
            opacity=std::max(0.f,opacity-dt/dance::FADE_OUT);
            if (!opacity || !selection || dancerShare<=0) { mode=0; opacity=0; }
            return false;
        }
        float duration=std::max(4.f,16*dancerShare);
        float cycle=duration/dancerShare;
        phase+=beats;
        bool restart=phase>=cycle || (drop && dancerShare>=.5f);
        if (restart) phase=0;
        if (phase<duration) {
            if (selection!=6) {
                mode=selection;
                leaving=false;
            } else if (drop ? mode!=3 || !(on>>2&1) : !mode || restart) {
                int next=pick(drop,d.intensity,on);
                leaving=!next;
                if (next) mode=last=next;
            }
        }
        bool showing=phase<duration && !leaving;
        if (showing) {
            opacity=std::min(1.f,opacity+beats*(drop ? 5.f : 1.5f));
        } else {
            opacity=std::max(0.f,opacity-beats*1.5f);
            if (!opacity) mode=0;
        }
        return drop && showing;
    }
};

// Short edits run over the shared, uninterrupted dance clock.
struct DanceEffects {
    double age=10, start=0;
    bool reverse=false, nextReverse=false;
    float trail=0, blur=0;
    double sample(double clock, double lag=0) const {
        double at=age-lag;
        if (at<0 || at>=1) return clock-lag;
        return start+(reverse ? -at : std::fmod(at,.25));
    }

    void advance(float dt, float period, bool beat, const Dynamics& d, const Signal& s, double clock) {
        age+=dt/period;
        bool drop=d.elapsed>0 && d.dropAge==0;
        if (drop || (beat && d.intensity>.58f && age>=3.7)) {
            start=clock;
            reverse=!drop && nextReverse;
            nextReverse=!reverse;
            age=0;
        }
        float high=std::min(1.f,5*(s.levels[4]+s.levels[5])/d.reference);
        float pulse=beat ? d.intensity : 0;
        trail=std::min(1.f,std::max({trail*std::exp(-dt*3.6f),d.burst,
            .7f*pulse,(d.intensity-.48f)*.68f}));
        float target=std::min(1.f,d.burst*.82f+high*d.intensity*.76f+.25f*pulse);
        blur+=(target-blur)*(1-std::exp(-dt*(target>blur ? 27 : 7)));
    }
};

// Clip IDs follow the left-to-right order of the independent formation.
struct DanceCast {
    int mode=0, solo=1, soloBeats=0;
    int previous=1, rotation=0;
    float morph=0;
    Shuffle soloBag;
    float together=0;
    bool skipDrop=false;

    // A Trio dancer and her trails always stand in her current lane.
    struct Place { float x, y; };
    Place place(int id) const {
        // Leave room for fully extended wrists at the edges of the mask.
        float center=184.f+296*((id+rotation)%3);
        if (id==2) center=std::clamp(center,212.f,746.f);
        if (id==0) center=std::max(208.f,center);
        return {center-180,id==0 ? 6.f : 0.f};
    }

    bool single() const { return mode==1 || mode==3 || mode==5; }
    int popPhrase=-1;
    Shuffle rippleBag;
    int ripple=-1;
    float tileSync=0;
    int tileDancer(int slot,bool prior=false) const {
        int phrase=popPhrase-(prior ? 1 : 0);
        return ((prior ? previous : solo)+(phrase%2==0 ? slot : 0))%3;
    }
    int tileScale() const {
        constexpr int steps[]{2,4,8,4,2};
        return mode==3 && popPhrase%3==0 && soloBeats>=3 && soloBeats<=7 ? steps[soloBeats-3] : 1;
    }
    void shuffleSolo(std::minstd_rand& rng) {
        if (mode==3) {
            popPhrase=(popPhrase+1)%6;
            ripple=rippleBag.pick(ripple,6,rng);
        }
        previous=solo;
        solo=soloBag.pick(soloBag.first ? -1 : solo,3,rng);
        morph=.42f;
        soloBeats=0;
    }
    void enter(int next, std::minstd_rand& rng) {
        if (mode==next) return;
        mode=next;
        tileSync=0;
        together=0;
        rotation=0;
        soloBeats=0;
        if (single()) shuffleSolo(rng);
        morph=0;
    }
    void advance(int next, float beats, bool beat, bool drop, std::minstd_rand& rng) {
        bool entered=next!=mode;
        enter(next,rng);
        morph=std::max(0.f,morph-beats);
        if (single()) {
            if (!entered && beat && ++soloBeats==16) shuffleSolo(rng);
            if (mode==3) {
                tileSync=drop ? 3.f : std::max(0.f,tileSync-beats);
                if (tileSync>0) morph=0;
            }
        } else if (mode==4) {
            float before=together;
            together=std::max(0.f,before-beats);
            if (before>1 && together<=1) rotation=(rotation+1)%3;
            if (drop) {
                if (!skipDrop && together==0) together=8;
                skipDrop=!skipDrop;
            }
        }
    }
};

// Cycle the three brighter palette stops behind the dark silhouettes.
// Keep the timing in sync with web/sequence.js.
struct DanceLight {
    int from=2, to=2;
    float progress=1;
    void advance(float dt, bool hit) {
        progress=std::min(1.f,progress+dt/.8f);
        if (!hit || progress<1) return;
        from=to;
        to=to==4 ? 2 : to+1;
        progress=0;
    }
};

struct Show {
    int scene = 0, palette = tidal, colorChoice = followMusic;
    Mood mood;
    float colorProgress=1, colorDuration=1;
    float sensitivity = 1, motion = 1, glow = 1, psychedelia = 1;
    Mirrors mirror;
    bool paused = false, cycle = true;
    double time = 0;
    float beatAge = 2;
    int dancers = 6; // Auto
    float dancerShare=.5f;
    DanceRhythm rhythm;
    DanceDirector director;
    DanceEffects danceFX;
    DanceCast cast;
    DanceLight light;
    // Read both ends from the live palette so its own fade can run independently.
    Color danceLight() const {
        float u=light.progress*light.progress*(3-2*light.progress);
        auto a=colors[light.from], b=colors[light.to];
        return {std::lerp(a.r,b.r,u),std::lerp(a.g,b.g,u),std::lerp(a.b,b.b,u)};
    }
    int danceMode() const { return dancers==6 ? director.mode : dancers; }
    float danceOpacity() const { return dancers && dancerShare>0 ? director.opacity : 0.f; }
    float danceStrength() const { return psychedelia*sensitivity; }
    float danceBlur() const { return std::min(1.f,danceFX.blur*danceStrength()); }
    float danceTrail() const { return std::min(1.f,danceFX.trail*danceStrength()*glow); }
    double danceBeat = 0, danceRate = 2;
    uint64_t previous = 0;
    BeatClock clock;
    SectionDetector sections;
    Dynamics dynamics;
    Shuffle sceneBag, paletteBag;
    // What shuffle and Auto may pick, by PickGroupId.
    std::array<unsigned,3> picks{everyPick(scenePicks),everyPick(dancePicks),everyPick(mirrorPicks)};
    std::minstd_rand rng{std::random_device{}()};
    std::array<float,sceneCount> weights{1}, startWeights{};
    std::array<Color,5> colors = std::to_array(palettes[tidal].stops), startColors{};
    float progress = 1, duration = 1;
    Signal signal{};

    void fade(float dt) {
        progress = std::min(1.f,progress + dt/duration);
        float u = progress*progress*(3 - 2*progress);
        for (int i = 0; i < sceneCount; ++i)
            weights[i] = std::lerp(startWeights[i],float(i == scene),u);
    }
    void fadeColors(float dt) {
        colorProgress = std::min(1.f,colorProgress + dt/colorDuration);
        float u = colorProgress*colorProgress*(3 - 2*colorProgress);
        for (size_t i = 0; i < colors.size(); ++i) {
            auto a = startColors[i], b = palettes[palette].stops[i];
            colors[i] = {std::lerp(a.r,b.r,u),std::lerp(a.g,b.g,u),std::lerp(a.b,b.b,u)};
        }
    }
    void changePalette(int next, float seconds) {
        startColors = colors;
        palette = next;
        colorDuration = seconds;
        colorProgress = paused ? 1.f : 0.f;
        fadeColors(0);
    }
    void transition(int nextScene, bool instant = false) {
        // Snapshot the visible mix so that even rapid manual changes stay continuous.
        startWeights = weights;
        scene = nextScene;
        progress = (paused || instant) ? 1.f : 0.f;
        duration = 2 * clock.period;
        fade(0);
    }
    void change(int index, bool instant = false) {
        sceneBag = {};
        transition((index + sceneCount) % sceneCount,instant);
        clock.restart();
    }
    void setPicks(int group, unsigned on) {
        if (picks[group] == on) return;
        picks[group] = on;
        if (group == scenePicks) sceneBag = {};
    }
    // Replace a first scene or mirror that is off, without a fade.
    void start() {
        unsigned on = picks[scenePicks];
        if (cycle && on && !(on>>scene&1)) transition(sceneBag.pick(scene,sceneCount,rng,nullptr,on),true);
        if (!mirror.mode && !(picks[mirrorPicks] & mirror.currentPick())) mirror.select(0,true,picks[mirrorPicks]);
    }
    void setPalette(int index) {
        paletteBag = {};
        colorChoice = index;
        if (index == followMusic) mood.cooldown = 0;
        else changePalette(index == shuffleColors ? paletteBag.pick(palette,paletteCount,rng) : index,2*clock.period);
    }
    void sourceChanged() {
        dynamics = {};
        rhythm = {}; // Keep the director so the current dancers fade out.
        mood = {};
        clock.restart();
    }
    void advance(const Signal& input, float dt) {
        bool beat = input.beats > previous;
        previous = input.beats;
        if (paused) return;
        signal = input;
        dynamics.advance(signal,dt);
        float power=0;
        for (float level:signal.levels) power+=level*level;
        rhythm.advance(dt,beat,std::sqrt(power),dynamics.reference);
        light.advance(dt,beat && rhythm.quiet==0);
        float dancePeriod=rhythm.period();
        bool danceDrop=director.advance(dt,dancePeriod,dynamics,rhythm.active,dancerShare,dancers,picks[dancePicks]);
        if (motion>0) cast.advance(danceMode(),dt/dancePeriod,beat,danceDrop,rng);
        else cast.enter(danceMode(),rng);
        // Ease into tempo changes. Never jump to a different pose on a kick.
        double rate = rhythm.tempo;
        rate *= .65+.58*dynamics.intensity+.42*dynamics.burst;
        if (beat) rate += .42*(std::round(danceBeat)-danceBeat);
        danceRate += (rate-danceRate)*(1-std::exp(-dt*6));
        if (rhythm.active || director.opacity>0) danceBeat += dt*danceRate*motion;
        danceFX.advance(dt,dancePeriod,beat,dynamics,signal,danceBeat);
        beatAge = beat ? 0 : beatAge + dt;
        if (progress < 1) fade(dt);
        if (colorProgress < 1) fadeColors(dt);
        int target = mood.advance(signal,dynamics,beat,dt);
        if (colorChoice == followMusic && dynamics.elapsed>0 && target>=0 && target!=palette) {
            changePalette(target,dynamics.burst>.6f ? .32f : std::max(1.2f,clock.period*3));
            mood.cooldown=2.8f;
        }
        bool major = sections.advance(signal,beat,dt) && cycle;
        bool scheduled = clock.advance(dt,beat,cycle);
        if (major || scheduled) {
            constexpr int warmth[]{0,1,2,2,1,1,2};
            static_assert(std::size(warmth)==paletteCount);
            float seconds = major ? std::clamp(clock.period*.65f,.18f,.42f) : 2*clock.period;
            // Without another scene that is on, only the colours and the mirror change.
            if (picks[scenePicks] & ~(1u<<scene)) {
                transition(sceneBag.pick(scene,sceneCount,rng,major ? family : nullptr,picks[scenePicks]));
                duration = seconds;
            }
            if (major) {
                clock.restart();
                clock.anchored = true;
                if (!mirror.mode) {
                    bool radial = mirror.current>=4 && mirror.current<=7;
                    // Left / right or Four-way after a radial mirror, and a radial one otherwise.
                    mirror.select(0,false,picks[mirrorPicks],radial ? 0b11u : 0b111100u);
                }
            }
            if (colorChoice == shuffleColors)
                changePalette(paletteBag.pick(palette,paletteCount,rng,major ? warmth : nullptr),seconds);
        }
        // Give the scene change room to breathe before folding the screen again.
        bool nearChange = cycle && clock.age < 1.5f && clock.count >= clock.interval - 2;
        mirror.advance(dt,beat,progress < 1 || nearChange || dynamics.intensity<.24f,picks[mirrorPicks]);
        time += dt * motion * (.085 + .63*dynamics.intensity + sensitivity *
            (dynamics.drive()*(.44*signal.energy+.56*signal.bass+1.45*signal.kick)+3.7*dynamics.burst));
    }
};
}
