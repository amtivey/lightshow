#include "analysis.h"
#include <algorithm>
#include <cmath>
#include <numbers>

namespace luma {
Analyzer::Analyzer(unsigned sampleRate) : rate(sampleRate) {
    for (int i = 0; i < size; ++i) {
        float theta = 2 * std::numbers::pi_v<float> * i / size;
        window[i] = 0.5f - 0.5f * std::cos(theta);
        if (i < size / 2) roots[i] = {std::cos(theta), -std::sin(theta)};
        for (int b = 1; b < size; b *= 2)
            reverse[i] = reverse[i] * 2 + ((i & b) != 0);
    }
    for (int i = 0; i < bands; ++i)
        bandFreq[i] = 35.f * std::pow(16000.f / 35.f, i / (bands - 1.f));
}

bool Analyzer::push(float left, float right) {
    input[pos] = {left, right};
    pos = (pos + 1) % size;
    if (++pending < hop) return false;
    pending = 0;
    analyze();
    return true;
}

void Analyzer::analyze() {
    for (int i = 0; i < size; ++i)
        bins[reverse[i]] = input[(pos + i) % size] * window[i];
    for (int step = 1; step < size; step *= 2) {
        for (int base = 0; base < size; base += step * 2) {
            for (int k = 0; k < step; ++k) {
                auto& a = bins[base + k];
                auto& b = bins[base + step + k];
                Complex t = b * roots[k * size / (2 * step)];
                b = a - t;
                a += t;
            }
        }
    }
    const float dt = float(hop) / rate;
    const float hz = float(rate) / size;
    std::array<float, size / 2 + 1> power{};
    float lows = 0, mids = 0, highs = 0, flux = 0;
    out.levels.fill(0);
    for (int i = 1; i < size / 2; ++i) {
        float freq = i * hz;
        if (freq > 18000) break;
        float p = (std::norm(bins[i]) + std::norm(bins[size - i])) * (4.f / (size * size));
        power[i] = p;
        int region = (freq>=100)+(freq>=250)+(freq>=650)+(freq>=1600)+(freq>=4500);
        out.levels[region] += p;
        if (freq < 180) lows += p;
        else if (freq < 2400) mids += p;
        else highs += p;
        // Weight upward changes in low-frequency power more heavily than hats.
        flux += std::max(0.f, p - previous[i]) * (freq < 180 ? 2.f : 0.35f);
        previous[i] = p;
    }
    float total = std::sqrt(lows + mids + highs);
    for (float& level : out.levels) level = std::sqrt(level);
    peak = std::max({0.002f, total, peak * std::exp(-dt / 1.2f)});
    auto level = [&](float magnitude) {
        float linear = std::max(0.f, magnitude - 0.00004f) / peak;
        return std::min(1.f, std::sqrt(linear));
    };
    auto follow = [&](float& current, float value, float decay) {
        current += (value - current) * (1 - std::exp(-dt / (value > current ? 0.012f : decay)));
    };
    follow(out.energy, level(total), 0.14f);
    follow(out.bass, level(std::sqrt(lows)), 0.155f);
    follow(out.mid, level(1.3f * std::sqrt(mids)), 0.115f);
    follow(out.treble, level(2.3f * std::sqrt(highs)), 0.075f);
    for (int i = 0; i < bands; ++i) {
        float bin = std::clamp(bandFreq[i] / hz, 1.f, float(size / 2 - 1));
        int k = int(bin);
        float p = std::lerp(power[k], power[k + 1], bin - k);
        for (int j = int(std::ceil(bin * 0.95f)); j <= bin * 1.05f && j < size / 2; ++j)
            p = std::max(p, power[j]);
        follow(out.spectrum[i], level(std::sqrt(p) * (1.4f + 0.055f * i)), 0.12f);
    }
    sinceBeat += dt;
    out.kick *= std::exp(-dt / 0.135f);
    if (sinceBeat >= 0.21f && total > 0.0005f &&
        flux > std::max(meanFlux * 3.1f, 0.017f * peak * peak) &&
        (lows > meanLow * 1.18f || flux > 0.10f * peak * peak)) {
        sinceBeat = 0;
        out.kick = 1;
        ++out.beats;
    }
    meanFlux += (flux - meanFlux) * (1 - std::exp(-dt / 0.30f));
    meanLow += (lows - meanLow) * (1 - std::exp(-dt / 0.23f));
}
}
