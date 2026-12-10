{ pkgs ? import <nixpkgs> { } }:
pkgs.mkShell {
  name = "netwatch";
  packages = [ pkgs.python313 ];
  shellHook = ''
    echo "NETWATCH dev shell: $(python3 --version). Run ./run.sh (live, sudo) or python3 netwatch.py --demo"
  '';
}
