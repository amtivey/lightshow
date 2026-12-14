#pragma once
#include "analysis.h"
#include <chrono>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

namespace luma {
struct Output {
    std::wstring id, name;
};
inline const Output allOutputs{L"all-outputs", L"All playback devices"};

enum class Status { connecting, listening, unavailable };
struct AudioState {
    Status status = Status::connecting;
    std::wstring device;
    Signal signal;
    uint64_t frames = 0;
    long error = 0;
};

class Audio {
public:
    static std::vector<Output> devices();
    void select(std::wstring id = {});
    AudioState read();
private:
    using Clock = std::chrono::steady_clock;
    std::mutex mutex;
    AudioState state;
    Clock::time_point lastData;
    std::wstring selected;
    unsigned revision = 0;
    void run(std::stop_token stop);
    void combine(std::stop_token stop, unsigned version);
    std::jthread worker;
};
}
