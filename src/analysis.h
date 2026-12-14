#pragma once
#include <array>
#include <complex>
#include <cstdint>

namespace luma {
constexpr int bands = 64;
struct Signal {
    // Pre-normalization amplitudes for recognizing changes in the arrangement.
    std::array<float,6> levels{};
    float bass = 0, mid = 0, treble = 0, energy = 0;
    float kick = 0;
    uint64_t beats = 0;
    std::array<float, bands> spectrum{};
};

// Stereo spectra share one complex FFT. A signal panned hard to one side or
// wired out of phase still contributes its full share of the spectral power.
class Analyzer {
public:
    explicit Analyzer(unsigned sampleRate);
    bool push(float left, float right);
    const Signal& signal() const { return out; }
private:
    static constexpr int size = 2048, hop = 512;
    using Complex = std::complex<float>;
    std::array<Complex, size> input{}, bins{};
    std::array<Complex, size / 2> roots{};
    std::array<float, size> window{};
    std::array<int, size> reverse{};
    std::array<float, bands> bandFreq{};
    std::array<float, size / 2 + 1> previous{};
    unsigned rate;
    int pos = 0, pending = 0;
    float peak = 0.025f, meanFlux = 0, meanLow = 0, sinceBeat = 1;
    Signal out;
    void analyze();
};
}
