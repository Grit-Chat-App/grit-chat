// swift-tools-version:5.9
import PackageDescription

// This package now exists for ONE thing: grit-relay-node, the proof harness. The consumer app is
// the React Native tree (ios/, src/), and the Swift app that once lived here is deleted; its
// loopback proof was strictly weaker than what the React Native path has now crossed a real relay
// from a physical iPhone, and no second path should stay in the repo unmaintained.
//
// GritChat is a CONSUMER of Hop, not a part of it: nothing here forks or reaches into the mesh
// source tree. Hop arrives as a dependency, and the dependency is pinned EXACTLY rather than with
// `from:`, so the contract this repo compiles against is the contract a reviewer can read.
//
let package = Package(
    name: "GritChat",
    platforms: [.iOS(.v16), .macOS(.v13)],
    products: [
        .executable(name: "grit-relay-node", targets: ["GritRelayNode"])
    ],
    dependencies: [
        .package(url: "https://github.com/hopmesh/hop-sdk-apple", exact: "0.0.5")
    ],
    targets: [
        .executableTarget(
            name: "GritRelayNode",
            dependencies: [
                .product(name: "Hop", package: "hop-sdk-apple"),
                .product(name: "HopContract", package: "hop-sdk-apple"),
            ]
        )
    ]
)
