{
  description = "NETWATCH // Night City LAN monitor (stdlib-only Python + offline three.js UI)";
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
  outputs = { self, nixpkgs }:
    let
      systems = [ "x86_64-linux" "aarch64-linux" ];
      forAll = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
    in {
      devShells = forAll (pkgs: {
        default = pkgs.mkShell { packages = [ pkgs.python313 ]; };
      });
      apps = forAll (pkgs: {
        demo = {
          type = "app";
          program = "${pkgs.writeShellScript "netwatch-demo" ''exec ${pkgs.python313}/bin/python3 ${self}/netwatch.py --demo "$@"''}";
        };
      });
    };
}
